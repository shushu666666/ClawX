import type { IncomingMessage, ServerResponse } from 'http';
import {
  assignChannelToAgent,
  clearChannelBinding,
  createAgent,
  deleteAgentConfig,
  finalizePreparedAgentCreate,
  finalizePreparedAgentDelete,
  finalizePreparedAgentDetailsUpdate,
  finalizePreparedAgentModelUpdate,
  finalizePreparedAgentNameUpdate,
  finalizePreparedAgentSkillsUpdate,
  finalizePreparedAssignChannelToAgent,
  finalizePreparedClearChannelBinding,
  isAgentPromptFileName,
  listAgentsSnapshot,
  prepareAgentDelete,
  prepareAgentDetailsUpdate,
  prepareAgentNameUpdate,
  prepareAgentModelUpdate,
  prepareAgentSkillsUpdate,
  prepareAssignChannelToAgent,
  prepareClearChannelBinding,
  prepareCreateAgent,
  provisionPreparedAgentCreate,
  readAgentPromptFile,
  removeAgentWorkspaceDirectory,
  resolveAccountIdForAgent,
  updateAgentDetails,
  updateAgentModel,
  updateAgentSkills,
  updateAgentName,
  writeAgentPromptFile,
  type AgentPromptFileName,
} from '../../utils/agent-config';
import { deleteChannelAccountConfig } from '../../utils/channel-config';
import { getOpenClawProvidersConfig, sanitizeOpenClawConfig } from '../../utils/openclaw-auth';
import {
  syncAgentModelRefToRuntime,
  syncAgentModelOverrideToRuntime,
  syncAllProviderAuthToRuntime,
} from '../../services/providers/provider-runtime-sync';
import type { HostApiContext } from '../context';
import { emitMutationAudit } from '../audit-utils';
import { parseJsonBody, sendJson, isGatewayTransitioning } from '../route-utils';
import { logger } from '../../utils/logger';

type GatewayConfigSnapshot = {
  hash?: string;
  config?: Record<string, unknown>;
};

type GatewayAgentFileResult = {
  agentId?: string;
  workspace?: string;
  file?: {
    content?: string;
    missing?: boolean;
  };
};

type PreparedConfigMutation<T> = {
  config: Record<string, unknown>;
  snapshot?: unknown;
} & T;

function parseModelProviderKey(modelRef: string | null): string | null {
  const trimmed = (modelRef || '').trim();
  const separatorIndex = trimmed.indexOf('/');
  if (separatorIndex <= 0 || separatorIndex >= trimmed.length - 1) {
    return null;
  }
  return trimmed.slice(0, separatorIndex);
}

function parseSkillsPayload(value: unknown): string[] | null {
  if (value === null) {
    return null;
  }
  if (!Array.isArray(value)) {
    throw new Error('skills must be an array or null');
  }
  return Array.from(new Set(
    value
      .map((item) => {
        if (typeof item !== 'string') {
          throw new Error('skills must contain only strings');
        }
        return item.trim();
      })
      .filter(Boolean),
  ));
}

function parseIdentityPayload(value: unknown) {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('identity must be an object or null');
  }
  const source = value as Record<string, unknown>;
  return {
    ...(typeof source.name === 'string' ? { name: source.name.trim() || null } : {}),
    ...(typeof source.emoji === 'string' ? { emoji: source.emoji.trim() || null } : {}),
    ...(typeof source.avatar === 'string' ? { avatar: source.avatar.trim() || null } : {}),
  };
}

function buildAgentUpdateParams(agentId: string, updates: Parameters<typeof updateAgentDetails>[1]) {
  if (updates.setAsDefault === true || updates.skills !== undefined) {
    return null;
  }
  if (updates.modelRef !== undefined && !(typeof updates.modelRef === 'string' && updates.modelRef.trim())) {
    return null;
  }
  if (updates.identity === null) {
    return null;
  }

  const params: Record<string, unknown> = { agentId };
  if (typeof updates.name === 'string' && updates.name.trim()) {
    params.name = updates.name.trim();
  }
  if (typeof updates.modelRef === 'string' && updates.modelRef.trim()) {
    params.model = updates.modelRef.trim();
  }
  if (updates.identity && typeof updates.identity === 'object') {
    const identity = updates.identity as Record<string, unknown>;
    if (typeof identity.emoji === 'string') {
      params.emoji = identity.emoji.trim();
    }
    if (typeof identity.avatar === 'string') {
      params.avatar = identity.avatar.trim();
    }
  }

  return Object.keys(params).length > 1 ? params : null;
}

function isRunnableGateway(ctx: HostApiContext): boolean {
  return ctx.gatewayManager.getStatus().state === 'running';
}

function requireGatewaySnapshot(snapshot: GatewayConfigSnapshot | undefined): {
  hash: string;
  config: Record<string, unknown>;
} {
  if (!snapshot?.hash || !snapshot.config || typeof snapshot.config !== 'object' || Array.isArray(snapshot.config)) {
    throw new Error('Gateway config snapshot is unavailable; please retry after Gateway is ready');
  }
  return {
    hash: snapshot.hash,
    config: snapshot.config,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isObjectWithId(value: unknown): value is Record<string, unknown> & { id: string } {
  return isRecord(value) && typeof value.id === 'string' && value.id.length > 0;
}

function valuesEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (left == null || right == null || typeof left !== 'object' || typeof right !== 'object') {
    return false;
  }
  return JSON.stringify(left, Object.keys(left).sort())
    === JSON.stringify(right, Object.keys(right).sort());
}

function buildAgentEntryPatch(
  previous: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> | null {
  const patch: Record<string, unknown> = { id: next.id };
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
  keys.delete('id');

  for (const key of keys) {
    if (!(key in next)) {
      patch[key] = null;
      continue;
    }
    if (!valuesEqual(previous[key], next[key])) {
      patch[key] = next[key];
    }
  }

  return Object.keys(patch).length > 1 ? patch : null;
}

function buildAgentListPatch(
  previousList: unknown,
  nextList: unknown,
): unknown[] | null {
  if (!Array.isArray(nextList)) {
    return null;
  }
  if (!Array.isArray(previousList) || !previousList.every(isObjectWithId) || !nextList.every(isObjectWithId)) {
    return nextList;
  }

  const previousById = new Map(previousList.map((entry) => [entry.id, entry]));
  const patchEntries: unknown[] = [];
  for (const nextEntry of nextList) {
    const previousEntry = previousById.get(nextEntry.id);
    if (!previousEntry) {
      patchEntries.push(nextEntry);
      continue;
    }
    const entryPatch = buildAgentEntryPatch(previousEntry, nextEntry);
    if (entryPatch) {
      patchEntries.push(entryPatch);
    }
  }
  return patchEntries.length > 0 ? patchEntries : null;
}

function buildAgentsPatchFromConfigs(
  previousConfig: Record<string, unknown>,
  nextConfig: Record<string, unknown>,
): Record<string, unknown> {
  const previousAgents = isRecord(previousConfig.agents) ? previousConfig.agents : {};
  const nextAgents = isRecord(nextConfig.agents) ? nextConfig.agents : {};
  const agentsPatch: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(previousAgents), ...Object.keys(nextAgents)]);

  for (const key of keys) {
    if (!(key in nextAgents)) {
      agentsPatch[key] = null;
      continue;
    }
    if (key === 'list') {
      const listPatch = buildAgentListPatch(previousAgents.list, nextAgents.list);
      if (listPatch) {
        agentsPatch.list = listPatch;
      }
      continue;
    }
    if (!valuesEqual(previousAgents[key], nextAgents[key])) {
      agentsPatch[key] = nextAgents[key];
    }
  }

  return {
    agents: Object.keys(agentsPatch).length > 0 ? agentsPatch : {},
  };
}

function buildBindingsPatch(config: Record<string, unknown>): Record<string, unknown> {
  return {
    bindings: Array.isArray(config.bindings) ? config.bindings : null,
  };
}

async function patchGatewayConfig(
  ctx: HostApiContext,
  baseHash: string,
  patch: Record<string, unknown>,
): Promise<void> {
  await ctx.gatewayManager.rpc(
    'config.patch',
    {
      baseHash,
      raw: JSON.stringify(patch),
    },
    15000,
  );
}

async function getGatewayConfigSnapshotForWrite(
  ctx: HostApiContext,
): Promise<{
  hash: string;
  config: Record<string, unknown>;
}> {
  await sanitizeOpenClawConfig();
  return requireGatewaySnapshot(
    await ctx.gatewayManager.rpc<GatewayConfigSnapshot>('config.get', {}, 15000),
  );
}

async function runAgentConfigMutation<TPrepared extends PreparedConfigMutation<object>, TResult>(
  ctx: HostApiContext,
  prepare: (config: Record<string, unknown>) => Promise<TPrepared>,
  applyLocal: () => Promise<TResult>,
  finalize: (prepared: TPrepared) => Promise<void>,
  buildPatch: (
    config: Record<string, unknown>,
    prepared: TPrepared,
    previousConfig: Record<string, unknown>,
  ) => Promise<Record<string, unknown>> | Record<string, unknown>,
  projectResult: (prepared: TPrepared) => TResult,
): Promise<TResult> {
  if (!isRunnableGateway(ctx)) {
    return applyLocal();
  }

  const gatewaySnapshot = await getGatewayConfigSnapshotForWrite(ctx);
  const prepared = await prepare(gatewaySnapshot.config);
  await patchGatewayConfig(
    ctx,
    gatewaySnapshot.hash,
    await buildPatch(prepared.config, prepared, gatewaySnapshot.config),
  );
  await finalize(prepared);
  return projectResult(prepared);
}

async function buildAgentModelHotPatch(
  previousConfig: Record<string, unknown>,
  nextConfig: Record<string, unknown>,
  modelRef: string | null,
): Promise<Record<string, unknown>> {
  const patch: Record<string, unknown> = buildAgentsPatchFromConfigs(previousConfig, nextConfig);
  const providerKey = parseModelProviderKey(modelRef);
  if (!providerKey) {
    return patch;
  }

  const providerSnapshot = await getOpenClawProvidersConfig();
  const providerEntry = providerSnapshot.providers[providerKey];
  if (providerEntry && typeof providerEntry === 'object' && !Array.isArray(providerEntry)) {
    patch.models = {
      providers: {
        [providerKey]: providerEntry,
      },
    };
  }
  return patch;
}

async function tryHotPatchAgentModel(
  ctx: HostApiContext,
  agentId: string,
  modelRef: string | null,
  options: { setAsDefault?: boolean } = {},
): Promise<Awaited<ReturnType<typeof prepareAgentModelUpdate>> | null> {
  if (!isRunnableGateway(ctx)) {
    return null;
  }

  const snapshot = await getGatewayConfigSnapshotForWrite(ctx);
  const prepared = await prepareAgentModelUpdate(snapshot.config, agentId, modelRef, options);
  const patch = await buildAgentModelHotPatch(snapshot.config, prepared.config, modelRef);
  await patchGatewayConfig(ctx, snapshot.hash, patch);
  await finalizePreparedAgentModelUpdate(prepared);
  return prepared;
}

async function readAgentPromptFileForRequest(
  ctx: HostApiContext,
  agentId: string,
  name: AgentPromptFileName,
) {
  if (!isRunnableGateway(ctx)) {
    return readAgentPromptFile(agentId, name);
  }

  const result = await ctx.gatewayManager.rpc<GatewayAgentFileResult>(
    'agents.files.get',
    { agentId, name },
    15000,
  );
  return {
    agentId,
    name,
    workspace: typeof result.workspace === 'string' ? result.workspace : '',
    content: typeof result.file?.content === 'string' ? result.file.content : '',
    missing: result.file?.missing === true,
  };
}

async function writeAgentPromptFileForRequest(
  ctx: HostApiContext,
  agentId: string,
  name: AgentPromptFileName,
  content: string,
) {
  if (!isRunnableGateway(ctx)) {
    return writeAgentPromptFile(agentId, name, content);
  }

  const result = await ctx.gatewayManager.rpc<GatewayAgentFileResult>(
    'agents.files.set',
    { agentId, name, content },
    15000,
  );
  return {
    agentId,
    name,
    workspace: typeof result.workspace === 'string' ? result.workspace : '',
    content: typeof result.file?.content === 'string' ? result.file.content : content,
    missing: false,
  };
}

import { exec } from 'child_process';
import { promisify } from 'util';
const execAsync = promisify(exec);

async function waitForGatewayState(
  readStatus: () => { state?: string },
  predicate: (state: string) => boolean,
  timeoutMs: number,
  intervalMs = 100,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = readStatus().state ?? 'unknown';
    if (predicate(state)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  const finalState = readStatus().state ?? 'unknown';
  return predicate(finalState);
}

/**
 * Force a full Gateway process restart after agent deletion.
 *
 * A SIGUSR1 in-process reload is NOT sufficient here: channel plugins
 * (e.g. Feishu) maintain long-lived WebSocket connections to external
 * services and do not disconnect accounts that were removed from the
 * config during an in-process reload.  The only reliable way to drop
 * stale bot connections is to kill the Gateway process entirely and
 * spawn a fresh one that reads the updated openclaw.json from scratch.
 */
export async function restartGatewayForAgentDeletion(ctx: HostApiContext): Promise<void> {
  try {
    // Capture the PID of the running Gateway BEFORE stop() clears it.
    const status = ctx.gatewayManager.getStatus();
    const pid = status.pid;
    const port = status.port;
    const shouldRecoverGateway = status.state !== 'stopped';
    logger.info('Restarting: cleaning runtime connections after agent deletion', { pid, port });

    // Force-kill the Gateway process by PID.  The manager's stop() only
    // kills "owned" processes; if the manager connected to an already-
    // running Gateway (ownsProcess=false), stop() simply closes the WS
    // and the old process stays alive with its stale channel connections.
    if (pid) {
      try {
        if (process.platform === 'win32') {
          await execAsync(`taskkill /F /PID ${pid} /T`);
        } else {
          process.kill(pid, 'SIGTERM');
          // Give it a moment to die
          await new Promise((resolve) => setTimeout(resolve, 500));
          try { process.kill(pid, 0); process.kill(pid, 'SIGKILL'); } catch { /* already dead */ }
        }
      } catch {
        // process already gone – that's fine
      }
    } else if (port) {
      // If we don't know the PID (e.g. connected to an orphaned Gateway from
      // a previous pnpm dev run), forcefully kill whatever is on the port.
      try {
        if (process.platform === 'darwin' || process.platform === 'linux') {
          // MUST use -sTCP:LISTEN. Otherwise lsof returns the client process (ClawX itself)
          // that has an ESTABLISHED WebSocket connection to the port, causing us to kill ourselves.
          const { stdout } = await execAsync(`lsof -t -i :${port} -sTCP:LISTEN`);
          const pids = stdout.trim().split('\n').filter(Boolean);
          for (const p of pids) {
            try { process.kill(parseInt(p, 10), 'SIGTERM'); } catch { /* ignore */ }
          }
          await new Promise((resolve) => setTimeout(resolve, 500));
          for (const p of pids) {
            try { process.kill(parseInt(p, 10), 'SIGKILL'); } catch { /* ignore */ }
          }
        } else if (process.platform === 'win32') {
          // Find PID listening on the port
          const { stdout } = await execAsync(`netstat -ano | findstr :${port}`);
          const lines = stdout.trim().split('\n');
          const pids = new Set<string>();
          for (const line of lines) {
            const parts = line.trim().split(/\s+/);
            if (parts.length >= 5 && parts[1].endsWith(`:${port}`) && parts[3] === 'LISTENING') {
              pids.add(parts[4]);
            }
          }
          for (const p of pids) {
            try { await execAsync(`taskkill /F /PID ${p} /T`); } catch { /* ignore */ }
          }
        }
      } catch {
        // Port might not be bound or command failed; ignore
      }
    }

    if (!shouldRecoverGateway) {
      logger.info('[agents] Gateway was already stopped; skipping post-deletion restart');
      return;
    }

    await waitForGatewayState(
      () => ctx.gatewayManager.getStatus(),
      (state) => state !== 'running',
      3000,
    );

    await ctx.gatewayManager.start();
    const recovered = await waitForGatewayState(
      () => ctx.gatewayManager.getStatus(),
      (state) => state === 'running',
      30000,
    );
    if (!recovered) {
      throw new Error(
        `Gateway did not recover after agent deletion (state=${ctx.gatewayManager.getStatus().state ?? 'unknown'})`,
      );
    }
    logger.info('[agents] Gateway restart completed after agent deletion');
  } catch (err) {
    logger.warn('[agents] Gateway restart after agent deletion failed:', err);
  }
}

export async function handleAgentRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  ctx: HostApiContext,
): Promise<boolean> {
  if (url.pathname === '/api/agents' && req.method === 'GET') {
    sendJson(res, 200, { success: true, ...(await listAgentsSnapshot()) });
    return true;
  }

  if (url.pathname.startsWith('/api/agents/') && req.method === 'GET') {
    const suffix = url.pathname.slice('/api/agents/'.length);
    const parts = suffix.split('/').filter(Boolean);
    if (parts.length === 3 && parts[1] === 'prompt-files') {
      try {
        const agentId = decodeURIComponent(parts[0]);
        const name = decodeURIComponent(parts[2]);
        if (!isAgentPromptFileName(name)) {
          sendJson(res, 400, { success: false, error: `Unsupported prompt file: ${name}` });
          return true;
        }
        const file = await readAgentPromptFileForRequest(ctx, agentId, name);
        sendJson(res, 200, { success: true, ...file });
      } catch (error) {
        sendJson(res, 500, { success: false, error: String(error) });
      }
      return true;
    }
  }

  if (url.pathname === '/api/agents' && req.method === 'POST') {
    if (isGatewayTransitioning(ctx)) {
      sendJson(res, 409, { success: false, error: 'Gateway is restarting, please try again later' });
      return true;
    }
    const startedAt = Date.now();
    try {
      const body = await parseJsonBody<{
        name: string;
        inheritWorkspace?: boolean;
      }>(req);
      if ('studio' in (body as Record<string, unknown>)) {
        throw new Error('studio payload is no longer supported for agent creation');
      }
      const created = await (async () => {
        if (!isRunnableGateway(ctx)) {
          return createAgent(body.name, { inheritWorkspace: body.inheritWorkspace });
        }
        const gatewaySnapshot = await getGatewayConfigSnapshotForWrite(ctx);
        const prepared = await prepareCreateAgent(gatewaySnapshot.config, body.name, {
          inheritWorkspace: body.inheritWorkspace,
        });
        await provisionPreparedAgentCreate(prepared);
        await patchGatewayConfig(
          ctx,
          gatewaySnapshot.hash,
          buildAgentsPatchFromConfigs(gatewaySnapshot.config, prepared.config),
        );
        await finalizePreparedAgentCreate(prepared);
        return {
          createdAgentId: prepared.createdAgentId,
          snapshot: prepared.snapshot,
        };
      })();
      const snapshot = created.snapshot;
      // Sync provider API keys to the new agent's auth-profiles.json before
      // returning success. If this runs in the background, users can open the
      // new agent immediately and hit "No API key found" before the sync lands.
      try {
        await syncAllProviderAuthToRuntime();
      } catch (err) {
        logger.warn('[agents] Failed to sync provider auth after agent creation:', err);
      }
      emitMutationAudit(req, ctx, {
        startedAt,
        action: 'agent.create',
        resourceType: 'agent',
        resourceId: created.createdAgentId,
        result: 'success',
        changedKeys: ['name', ...(body.inheritWorkspace !== undefined ? ['inheritWorkspace'] : [])],
      });
      sendJson(res, 200, { success: true, createdAgentId: created.createdAgentId, ...snapshot });
    } catch (error) {
      emitMutationAudit(req, ctx, {
        startedAt,
        action: 'agent.create',
        resourceType: 'agent',
        result: 'failure',
        error,
      });
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname.startsWith('/api/agents/') && req.method === 'PUT') {
    if (isGatewayTransitioning(ctx)) {
      sendJson(res, 409, { success: false, error: 'Gateway is restarting, please try again later' });
      return true;
    }
    const suffix = url.pathname.slice('/api/agents/'.length);
    const parts = suffix.split('/').filter(Boolean);

    if (parts.length === 3 && parts[1] === 'prompt-files') {
      const startedAt = Date.now();
      try {
        const agentId = decodeURIComponent(parts[0]);
        const name = decodeURIComponent(parts[2]);
        if (!isAgentPromptFileName(name)) {
          sendJson(res, 400, { success: false, error: `Unsupported prompt file: ${name}` });
          return true;
        }
        const body = await parseJsonBody<{ content?: unknown }>(req);
        if (typeof body.content !== 'string') {
          throw new Error('content must be a string');
        }
        const file = await writeAgentPromptFileForRequest(ctx, agentId, name, body.content);
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.update-prompt-file',
          resourceType: 'agent',
          resourceId: agentId,
          result: 'success',
          changedKeys: [name],
        });
        sendJson(res, 200, { success: true, ...file });
      } catch (error) {
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.update-prompt-file',
          resourceType: 'agent',
          result: 'failure',
          changedKeys: ['prompt-file'],
          error,
        });
        sendJson(res, 500, { success: false, error: String(error) });
      }
      return true;
    }

    if (parts.length === 1) {
      const startedAt = Date.now();
      try {
        const body = await parseJsonBody<{ name: string }>(req);
        const agentId = decodeURIComponent(parts[0]);
        const snapshot = await runAgentConfigMutation(
          ctx,
          (config) => prepareAgentNameUpdate(config, agentId, body.name),
          () => updateAgentName(agentId, body.name),
          finalizePreparedAgentNameUpdate,
          (config, _prepared, previousConfig) => buildAgentsPatchFromConfigs(previousConfig, config),
          (prepared) => prepared.snapshot,
        );
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.update-name',
          resourceType: 'agent',
          resourceId: agentId,
          result: 'success',
          changedKeys: ['name'],
        });
        sendJson(res, 200, { success: true, ...snapshot });
      } catch (error) {
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.update-name',
          resourceType: 'agent',
          result: 'failure',
          changedKeys: ['name'],
          error,
        });
        sendJson(res, 500, { success: false, error: String(error) });
      }
      return true;
    }

    if (parts.length === 2 && parts[1] === 'details') {
      const startedAt = Date.now();
      const changedKeys: string[] = [];
      try {
        const body = await parseJsonBody<{
          name?: unknown;
          identity?: unknown;
          modelRef?: unknown;
          setAsDefault?: unknown;
          skills?: unknown;
        }>(req);
        const agentId = decodeURIComponent(parts[0]);
        const updates: Parameters<typeof updateAgentDetails>[1] = {};
        if ('name' in body) {
          if (typeof body.name !== 'string') throw new Error('name must be a string');
          updates.name = body.name;
          changedKeys.push('name');
        }
        if ('identity' in body) {
          updates.identity = parseIdentityPayload(body.identity);
          changedKeys.push('identity');
        }
        if ('modelRef' in body) {
          if (body.modelRef !== null && typeof body.modelRef !== 'string') {
            throw new Error('modelRef must be a string or null');
          }
          updates.modelRef = body.modelRef ?? null;
          changedKeys.push('modelRef');
        }
        if (body.setAsDefault === true) {
          updates.setAsDefault = true;
          changedKeys.push('setAsDefault');
        }
        if ('skills' in body) {
          updates.skills = parseSkillsPayload(body.skills);
          changedKeys.push('skills');
        }

        let snapshot;
        const agentUpdateParams = isRunnableGateway(ctx) ? buildAgentUpdateParams(agentId, updates) : null;
        if (agentUpdateParams) {
          await ctx.gatewayManager.rpc('agents.update', agentUpdateParams, 15000);
          snapshot = await listAgentsSnapshot();
        } else {
          snapshot = await runAgentConfigMutation(
            ctx,
            (config) => prepareAgentDetailsUpdate(config, agentId, updates),
            () => updateAgentDetails(agentId, updates),
            finalizePreparedAgentDetailsUpdate,
            (config, _prepared, previousConfig) => buildAgentsPatchFromConfigs(previousConfig, config),
            (prepared) => prepared.snapshot,
          );
        }
        if ('modelRef' in body) {
          try {
            await syncAllProviderAuthToRuntime();
            await syncAgentModelOverrideToRuntime(agentId);
          } catch (syncError) {
            logger.warn('[agents] Failed to sync runtime after updating agent details:', syncError);
          }
        }
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.update-details',
          resourceType: 'agent',
          resourceId: agentId,
          result: 'success',
          changedKeys,
        });
        sendJson(res, 200, { success: true, ...snapshot });
      } catch (error) {
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.update-details',
          resourceType: 'agent',
          result: 'failure',
          changedKeys,
          error,
        });
        sendJson(res, 500, { success: false, error: String(error) });
      }
      return true;
    }

    if (parts.length === 3 && parts[1] === 'model' && parts[2] === 'runtime') {
      try {
        const body = await parseJsonBody<{ modelRef?: string | null }>(req);
        const agentId = decodeURIComponent(parts[0]);

        await syncAllProviderAuthToRuntime();
        await syncAgentModelRefToRuntime(agentId, body.modelRef ?? null);

        sendJson(res, 200, {
          success: true,
          agentId,
          modelRef: body.modelRef ?? null,
        });
      } catch (error) {
        sendJson(res, 500, { success: false, error: String(error) });
      }
      return true;
    }

    if (parts.length === 2 && parts[1] === 'model') {
      const startedAt = Date.now();
      try {
        const body = await parseJsonBody<{ modelRef?: string | null; setAsDefault?: boolean }>(req);
        const agentId = decodeURIComponent(parts[0]);
        const updateOptions = {
          setAsDefault: body.setAsDefault === true,
        };
        let snapshot;
        let usedAgentUpdate = false;
        let hotPatched = false;
        const normalizedModelRef = typeof body.modelRef === 'string' ? body.modelRef.trim() : '';
        if (isRunnableGateway(ctx) && normalizedModelRef && !updateOptions.setAsDefault) {
          await ctx.gatewayManager.rpc(
            'agents.update',
            { agentId, model: normalizedModelRef },
            15000,
          );
          snapshot = await listAgentsSnapshot();
          usedAgentUpdate = true;
        } else {
          const prepared = await tryHotPatchAgentModel(ctx, agentId, body.modelRef ?? null, updateOptions);
          hotPatched = Boolean(prepared);
          snapshot = prepared
            ? prepared.snapshot
            : await updateAgentModel(agentId, body.modelRef ?? null, updateOptions);
        }
        try {
          await syncAllProviderAuthToRuntime();
          // Ensure this agent's runtime model registry reflects the new model override.
          await syncAgentModelOverrideToRuntime(agentId);
        } catch (syncError) {
          logger.warn('[agents] Failed to sync runtime after updating agent model:', syncError);
        }
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.update-model',
          resourceType: 'agent',
          resourceId: agentId,
          result: 'success',
          changedKeys: ['modelRef', ...(body.setAsDefault ? ['setAsDefault'] : [])],
          metadata: {
            hotPatched: usedAgentUpdate || hotPatched,
            agentUpdate: usedAgentUpdate,
          },
        });
        sendJson(res, 200, { success: true, ...snapshot });
      } catch (error) {
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.update-model',
          resourceType: 'agent',
          result: 'failure',
          changedKeys: ['modelRef'],
          error,
        });
        sendJson(res, 500, { success: false, error: String(error) });
      }
      return true;
    }

    if (parts.length === 2 && parts[1] === 'skills') {
      const startedAt = Date.now();
      try {
        const body = await parseJsonBody<{ skills?: unknown }>(req);
        if (!('skills' in body)) {
          throw new Error('skills is required');
        }
        const agentId = decodeURIComponent(parts[0]);
        const skills = parseSkillsPayload(body.skills);
        const snapshot = await runAgentConfigMutation(
          ctx,
          (config) => prepareAgentSkillsUpdate(config, agentId, skills),
          () => updateAgentSkills(agentId, skills),
          finalizePreparedAgentSkillsUpdate,
          (config, _prepared, previousConfig) => buildAgentsPatchFromConfigs(previousConfig, config),
          (prepared) => prepared.snapshot,
        );
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.update-skills',
          resourceType: 'agent',
          resourceId: agentId,
          result: 'success',
          changedKeys: ['skills'],
        });
        sendJson(res, 200, { success: true, ...snapshot });
      } catch (error) {
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.update-skills',
          resourceType: 'agent',
          result: 'failure',
          changedKeys: ['skills'],
          error,
        });
        sendJson(res, 500, { success: false, error: String(error) });
      }
      return true;
    }

    if (parts.length === 3 && parts[1] === 'channels') {
      const startedAt = Date.now();
      try {
        const agentId = decodeURIComponent(parts[0]);
        const channelType = decodeURIComponent(parts[2]);
        const snapshot = await runAgentConfigMutation(
          ctx,
          (config) => prepareAssignChannelToAgent(config, agentId, channelType),
          () => assignChannelToAgent(agentId, channelType),
          finalizePreparedAssignChannelToAgent,
          (config) => buildBindingsPatch(config),
          (prepared) => prepared.snapshot,
        );
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.assign-channel',
          resourceType: 'agent',
          resourceId: agentId,
          result: 'success',
          changedKeys: ['channelType'],
          metadata: {
            channelType,
          },
        });
        sendJson(res, 200, { success: true, ...snapshot });
      } catch (error) {
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.assign-channel',
          resourceType: 'agent',
          result: 'failure',
          changedKeys: ['channelType'],
          error,
        });
        sendJson(res, 500, { success: false, error: String(error) });
      }
      return true;
    }
  }

  if (url.pathname.startsWith('/api/agents/') && req.method === 'DELETE') {
    if (isGatewayTransitioning(ctx)) {
      sendJson(res, 409, { success: false, error: 'Gateway is restarting, please try again later' });
      return true;
    }
    const suffix = url.pathname.slice('/api/agents/'.length);
    const parts = suffix.split('/').filter(Boolean);

    if (parts.length === 1) {
      const startedAt = Date.now();
      try {
        const agentId = decodeURIComponent(parts[0]);
        const { snapshot, removedEntry } = await (async () => {
          if (!isRunnableGateway(ctx)) {
            return deleteAgentConfig(agentId);
          }
          const gatewaySnapshot = await getGatewayConfigSnapshotForWrite(ctx);
          const prepared = await prepareAgentDelete(gatewaySnapshot.config, agentId);
          await ctx.gatewayManager.rpc(
            'agents.delete',
            {
              agentId,
              deleteFiles: false,
            },
            15000,
          );
          await finalizePreparedAgentDelete(prepared);
          return {
            snapshot: prepared.snapshot,
            removedEntry: prepared.removedEntry,
          };
        })();
        // Delete workspace after the config entry is removed so local role
        // cleanup matches the persisted state without forcing a gateway restart.
        await removeAgentWorkspaceDirectory(removedEntry).catch((err) => {
          logger.warn('[agents] Failed to remove workspace after agent deletion:', err);
        });
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.delete',
          resourceType: 'agent',
          resourceId: agentId,
          result: 'success',
          changedKeys: ['*'],
        });
        sendJson(res, 200, { success: true, ...snapshot });
      } catch (error) {
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.delete',
          resourceType: 'agent',
          result: 'failure',
          changedKeys: ['*'],
          error,
        });
        sendJson(res, 500, { success: false, error: String(error) });
      }
      return true;
    }

    if (parts.length === 3 && parts[1] === 'channels') {
      const startedAt = Date.now();
      try {
        const agentId = decodeURIComponent(parts[0]);
        const channelType = decodeURIComponent(parts[2]);
        const ownerId = agentId.trim().toLowerCase();
        const snapshotBefore = await listAgentsSnapshot();
        const ownedAccountIds = Object.entries(snapshotBefore.channelAccountOwners)
          .filter(([channelAccountKey, owner]) => {
            if (owner !== ownerId) return false;
            return channelAccountKey.startsWith(`${channelType}:`);
          })
          .map(([channelAccountKey]) => channelAccountKey.slice(channelAccountKey.indexOf(':') + 1));
        // Backward compatibility for legacy agentId->accountId mapping.
        if (ownedAccountIds.length === 0) {
          const legacyAccountId = resolveAccountIdForAgent(agentId);
          if (snapshotBefore.channelAccountOwners[`${channelType}:${legacyAccountId}`] === ownerId) {
            ownedAccountIds.push(legacyAccountId);
          }
        }

        for (const accountId of ownedAccountIds) {
          await deleteChannelAccountConfig(channelType, accountId);
          await runAgentConfigMutation(
            ctx,
            (config) => prepareClearChannelBinding(config, channelType, accountId),
            () => clearChannelBinding(channelType, accountId),
            finalizePreparedClearChannelBinding,
            (config) => buildBindingsPatch(config),
            (prepared) => prepared.snapshot,
          );
        }
        const snapshot = await listAgentsSnapshot();
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.remove-channel',
          resourceType: 'agent',
          resourceId: agentId,
          result: 'success',
          changedKeys: ['channelType'],
          metadata: {
            channelType,
            removedAccountCount: ownedAccountIds.length,
          },
        });
        sendJson(res, 200, { success: true, ...snapshot });
      } catch (error) {
        emitMutationAudit(req, ctx, {
          startedAt,
          action: 'agent.remove-channel',
          resourceType: 'agent',
          result: 'failure',
          changedKeys: ['channelType'],
          error,
        });
        sendJson(res, 500, { success: false, error: String(error) });
      }
      return true;
    }
  }

  return false;
}
