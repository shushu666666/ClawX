import { access, copyFile, mkdir, readdir, readFile, rm, writeFile } from 'fs/promises';
import { constants } from 'fs';
import { join, normalize } from 'path';
import { randomBytes } from 'crypto';
import { deleteAgentChannelAccounts, listConfiguredChannels, readOpenClawConfig, writeOpenClawConfig } from './channel-config';
import { withConfigLock } from './config-mutex';
import { expandPath, getOpenClawConfigDir } from './paths';
import * as logger from './logger';
import { toUiChannelType } from './channel-alias';

const MAIN_AGENT_ID = 'main';
const MAIN_AGENT_NAME = 'Main Role';
const DEFAULT_ACCOUNT_ID = 'default';
const DEFAULT_WORKSPACE_PATH = '~/.openclaw/workspace';
const AGENT_BOOTSTRAP_FILES = [
  'AGENTS.md',
  'SOUL.md',
  'TOOLS.md',
  'USER.md',
  'IDENTITY.md',
  'HEARTBEAT.md',
  'BOOT.md',
];
const AGENT_EDITABLE_PROMPT_FILES = [
  'SOUL.md',
  'AGENTS.md',
  'IDENTITY.md',
  'USER.md',
] as const;
const AGENT_RUNTIME_FILES = [
  'auth-profiles.json',
  'models.json',
];

interface AgentModelConfig {
  primary?: string;
  [key: string]: unknown;
}

interface AgentDefaultsConfig {
  workspace?: string;
  model?: string | AgentModelConfig;
  skills?: string[];
  [key: string]: unknown;
}

interface AgentIdentitySummary {
  name?: string | null;
  emoji?: string | null;
  avatar?: string | null;
}

interface AgentListEntry extends Record<string, unknown> {
  id: string;
  name?: string;
  default?: boolean;
  workspace?: string;
  agentDir?: string;
  model?: string | AgentModelConfig;
  skills?: string[];
  identity?: AgentIdentitySummary;
}

interface AgentsConfig extends Record<string, unknown> {
  defaults?: AgentDefaultsConfig;
  list?: AgentListEntry[];
}

interface BindingMatch extends Record<string, unknown> {
  channel?: string;
  accountId?: string;
}

interface BindingConfig extends Record<string, unknown> {
  agentId?: string;
  match?: BindingMatch;
}

interface ChannelSectionConfig extends Record<string, unknown> {
  accounts?: Record<string, Record<string, unknown>>;
  defaultAccount?: string;
  enabled?: boolean;
}

interface AgentConfigDocument extends Record<string, unknown> {
  models?: {
    providers?: Record<string, {
      models?: Array<{ id?: string | null }>;
      [key: string]: unknown;
    }>;
    [key: string]: unknown;
  };
  agents?: AgentsConfig;
  bindings?: BindingConfig[];
  channels?: Record<string, ChannelSectionConfig>;
  session?: {
    mainKey?: string;
    [key: string]: unknown;
  };
}

export interface AgentSummary {
  id: string;
  name: string;
  isDefault: boolean;
  modelRef: string | null;
  modelSource: 'agent' | 'default';
  workspace: string;
  mainSessionKey: string;
  channelTypes: string[];
  skills: string[] | null;
  skillsSource: 'agent' | 'default' | 'none';
  identity?: AgentIdentitySummary | null;
}

export interface AgentsSnapshot {
  agents: AgentSummary[];
  defaultAgentId: string;
  defaultModelRef: string | null;
  configuredChannelTypes: string[];
  channelOwners: Record<string, string>;
  channelAccountOwners: Record<string, string>;
}

export type AgentPromptFileName = typeof AGENT_EDITABLE_PROMPT_FILES[number];

export interface AgentPromptFileSnapshot {
  agentId: string;
  name: AgentPromptFileName;
  workspace: string;
  content: string;
  missing: boolean;
}

type PreparedAgentModelUpdate = {
  agentId: string;
  config: AgentConfigDocument;
  normalizedModelRef: string | null;
  snapshot: AgentsSnapshot;
};

export type PreparedAgentCreate = {
  config: AgentConfigDocument;
  createdAgentId: string;
  createdAgent: AgentListEntry;
  inheritWorkspace: boolean;
  snapshot: AgentsSnapshot;
};

export type PreparedAgentNameUpdate = {
  agentId: string;
  config: AgentConfigDocument;
  normalizedName: string;
  snapshot: AgentsSnapshot;
};

export type PreparedAgentSkillsUpdate = {
  agentId: string;
  config: AgentConfigDocument;
  skills: AgentSkillsUpdate;
  snapshot: AgentsSnapshot;
};

export type PreparedAgentDetailsUpdate = {
  agentId: string;
  config: AgentConfigDocument;
  changedKeys: string[];
  snapshot: AgentsSnapshot;
};

export type PreparedAgentDelete = {
  agentId: string;
  config: AgentConfigDocument;
  removedEntry: AgentListEntry;
  ownedLegacyAccounts: Set<string>;
  snapshot: AgentsSnapshot;
};

export type PreparedAgentChannelAssignment = {
  agentId: string;
  channelType: string;
  accountId: string;
  config: AgentConfigDocument;
  snapshot: AgentsSnapshot;
};

export type PreparedChannelBindingClear = {
  channelType: string;
  accountId?: string;
  config: AgentConfigDocument;
  snapshot: AgentsSnapshot;
};

type AgentModelUpdateOptions = {
  setAsDefault?: boolean;
};

type AgentSkillsUpdate = string[] | null;

export type AgentDetailsUpdate = {
  name?: string;
  identity?: AgentIdentitySummary | null;
  modelRef?: string | null;
  setAsDefault?: boolean;
  skills?: string[] | null;
};

function cloneConfig(inputConfig: Record<string, unknown>): AgentConfigDocument {
  return structuredClone(inputConfig ?? {}) as AgentConfigDocument;
}

function resolveModelRef(model: unknown): string | null {
  if (typeof model === 'string' && model.trim()) {
    return model.trim();
  }

  if (model && typeof model === 'object') {
    const primary = (model as AgentModelConfig).primary;
    if (typeof primary === 'string' && primary.trim()) {
      return primary.trim();
    }
  }

  return null;
}

function normalizeAgentName(name: string): string {
  return name.trim() || 'Agent';
}

function normalizeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(
    value
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean),
  ));
}

function normalizeOptionalStringList(value: unknown): string[] | null {
  return Array.isArray(value) ? normalizeStringList(value) : null;
}

function normalizeAgentIdentity(value: unknown): AgentIdentitySummary | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const name = typeof source.name === 'string' && source.name.trim() ? source.name.trim() : null;
  const emoji = typeof source.emoji === 'string' && source.emoji.trim() ? source.emoji.trim() : null;
  const avatar = typeof source.avatar === 'string' && source.avatar.trim() ? source.avatar.trim() : null;
  if (!name && !emoji && !avatar) return null;
  return {
    ...(name ? { name } : {}),
    ...(emoji ? { emoji } : {}),
    ...(avatar ? { avatar } : {}),
  };
}

async function resolveAgentStudioState(config: AgentConfigDocument): Promise<{
  config: AgentConfigDocument;
  changed: boolean;
}> {
  let changed = false;

  const agentsConfig = (config.agents && typeof config.agents === 'object'
    ? { ...(config.agents as AgentsConfig) }
    : undefined);

  if (agentsConfig && Array.isArray(agentsConfig.list)) {
    const nextList = agentsConfig.list.map((entry) => {
      if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || !entry.id.trim()) {
        return entry;
      }

      if ('studio' in entry) {
        const { studio: _studio, ...rest } = entry as AgentListEntry;
        changed = true;
        return rest;
      }

      return entry;
    });

    config.agents = {
      ...agentsConfig,
      list: nextList as AgentListEntry[],
    };
  }

  return {
    config,
    changed,
  };
}

function createAgentIdCandidate(): string {
  return `a-${randomBytes(4).toString('hex')}`;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function ensureDir(path: string): Promise<void> {
  if (!(await fileExists(path))) {
    await mkdir(path, { recursive: true });
  }
}

export function isAgentPromptFileName(value: string): value is AgentPromptFileName {
  return (AGENT_EDITABLE_PROMPT_FILES as readonly string[]).includes(value);
}

function resolveAgentWorkspacePath(config: AgentConfigDocument, agentId: string): string {
  const { entries } = normalizeAgentsConfig(config);
  const entry = entries.find((agentEntry) => agentEntry.id === agentId);
  if (!entry) {
    throw new Error(`Agent "${agentId}" not found`);
  }
  const workspace = entry.workspace || (
    entry.id === MAIN_AGENT_ID
      ? getDefaultWorkspacePath(config)
      : `~/.openclaw/workspace-${entry.id}`
  );
  return expandPath(workspace);
}

export async function readAgentPromptFile(
  agentId: string,
  name: AgentPromptFileName,
): Promise<AgentPromptFileSnapshot> {
  const config = await readOpenClawConfig() as AgentConfigDocument;
  const workspace = resolveAgentWorkspacePath(config, agentId);
  const filePath = join(workspace, name);
  try {
    return {
      agentId,
      name,
      workspace,
      content: await readFile(filePath, 'utf8'),
      missing: false,
    };
  } catch (error) {
    const code = typeof error === 'object' && error && 'code' in error ? String((error as { code?: unknown }).code) : '';
    if (code !== 'ENOENT') {
      throw error;
    }
    return {
      agentId,
      name,
      workspace,
      content: '',
      missing: true,
    };
  }
}

export async function writeAgentPromptFile(
  agentId: string,
  name: AgentPromptFileName,
  content: string,
): Promise<AgentPromptFileSnapshot> {
  const config = await readOpenClawConfig() as AgentConfigDocument;
  const workspace = resolveAgentWorkspacePath(config, agentId);
  await ensureDir(workspace);
  await writeFile(join(workspace, name), content, 'utf8');
  return {
    agentId,
    name,
    workspace,
    content,
    missing: false,
  };
}

// TODO: Re-implement with prompt-file sync mechanism instead of AGENTS.md injection
async function syncAgentWorkspaceStudioContextFromConfig(
  _config: AgentConfigDocument,
  _agentId: string,
): Promise<void> {
  return Promise.resolve();
}

export async function syncAllAgentWorkspaceStudioContexts(): Promise<void> {
  return Promise.resolve();
}

function getDefaultWorkspacePath(config: AgentConfigDocument): string {
  const defaults = (config.agents && typeof config.agents === 'object'
    ? (config.agents as AgentsConfig).defaults
    : undefined);
  return typeof defaults?.workspace === 'string' && defaults.workspace.trim()
    ? defaults.workspace
    : DEFAULT_WORKSPACE_PATH;
}

function getDefaultAgentDirPath(agentId: string): string {
  return `~/.openclaw/agents/${agentId}/agent`;
}

function createImplicitMainEntry(config: AgentConfigDocument): AgentListEntry {
  return {
    id: MAIN_AGENT_ID,
    name: MAIN_AGENT_NAME,
    default: true,
    workspace: getDefaultWorkspacePath(config),
    agentDir: getDefaultAgentDirPath(MAIN_AGENT_ID),
  };
}

function normalizeAgentsConfig(config: AgentConfigDocument): {
  agentsConfig: AgentsConfig;
  entries: AgentListEntry[];
  defaultAgentId: string;
  syntheticMain: boolean;
} {
  const agentsConfig = (config.agents && typeof config.agents === 'object'
    ? { ...(config.agents as AgentsConfig) }
    : {}) as AgentsConfig;
  const rawEntries = Array.isArray(agentsConfig.list)
    ? agentsConfig.list.filter((entry): entry is AgentListEntry => (
      Boolean(entry) && typeof entry === 'object' && typeof entry.id === 'string' && entry.id.trim().length > 0
    ))
    : [];

  if (rawEntries.length === 0) {
    const main = createImplicitMainEntry(config);
    return {
      agentsConfig,
      entries: [main],
      defaultAgentId: MAIN_AGENT_ID,
      syntheticMain: true,
    };
  }

  const defaultEntry = rawEntries.find((entry) => entry.default) ?? rawEntries[0];
  return {
    agentsConfig,
    entries: rawEntries.map((entry) => {
      const nextEntry = { ...entry };
      delete nextEntry.description;
      return nextEntry;
    }),
    defaultAgentId: defaultEntry.id,
    syntheticMain: false,
  };
}

function applyDefaultAgentSelection(entries: AgentListEntry[], defaultAgentId: string): AgentListEntry[] {
  return entries.map((entry) => {
    const nextEntry: AgentListEntry = { ...entry };
    if (entry.id === defaultAgentId) {
      nextEntry.default = true;
    } else {
      delete nextEntry.default;
    }
    return nextEntry;
  });
}

function isChannelBinding(binding: unknown): binding is BindingConfig {
  if (!binding || typeof binding !== 'object') return false;
  const candidate = binding as BindingConfig;
  if (typeof candidate.agentId !== 'string' || !candidate.agentId) return false;
  if (!candidate.match || typeof candidate.match !== 'object' || Array.isArray(candidate.match)) return false;
  if (typeof candidate.match.channel !== 'string' || !candidate.match.channel) return false;
  const keys = Object.keys(candidate.match);
  // Accept bindings with just {channel} or {channel, accountId}
  if (keys.length === 1 && keys[0] === 'channel') return true;
  if (keys.length === 2 && keys.includes('channel') && keys.includes('accountId')) return true;
  return false;
}

/** Normalize agent ID for consistent comparison (bindings vs entries). */
function normalizeAgentIdForBinding(id: string): string {
  return (id ?? '').trim().toLowerCase() || '';
}

function normalizeMainKey(value: unknown): string {
  if (typeof value !== 'string') return 'main';
  const trimmed = value.trim().toLowerCase();
  return trimmed || 'main';
}

function buildAgentMainSessionKey(config: AgentConfigDocument, agentId: string): string {
  return `agent:${normalizeAgentIdForBinding(agentId) || MAIN_AGENT_ID}:${normalizeMainKey(config.session?.mainKey)}`;
}

/**
 * Returns a map of channelType -> agentId from bindings.
 * Account-scoped bindings are preferred; channel-wide bindings serve as fallback.
 * Multiple agents can own the same channel type (different accounts).
 */
function getChannelBindingMap(bindings: unknown): {
  channelToAgent: Map<string, string>;
  accountToAgent: Map<string, string>;
} {
  const channelToAgent = new Map<string, string>();
  const accountToAgent = new Map<string, string>();
  if (!Array.isArray(bindings)) return { channelToAgent, accountToAgent };

  for (const binding of bindings) {
    if (!isChannelBinding(binding)) continue;
    const agentId = normalizeAgentIdForBinding(binding.agentId!);
    const channel = binding.match?.channel;
    if (!agentId || !channel) continue;

    const accountId = binding.match?.accountId;
    if (accountId) {
      accountToAgent.set(`${channel}:${accountId}`, agentId);
    } else {
      channelToAgent.set(channel, agentId);
    }
  }

  return { channelToAgent, accountToAgent };
}

function upsertBindingsForChannel(
  bindings: unknown,
  channelType: string,
  agentId: string | null,
  accountId?: string,
  options: { replaceExistingAgentChannelBinding?: boolean; clearChannelWideBinding?: boolean } = {},
): BindingConfig[] | undefined {
  const normalizedAgentId = agentId ? normalizeAgentIdForBinding(agentId) : '';
  const replaceExistingAgentChannelBinding = options.replaceExistingAgentChannelBinding !== false;
  const nextBindings = Array.isArray(bindings)
    ? [...bindings as BindingConfig[]].filter((binding) => {
      if (!isChannelBinding(binding)) return true;
      if (binding.match?.channel !== channelType) return true;
      if (options.clearChannelWideBinding && !binding.match?.accountId) {
        return false;
      }
      // Keep a single account binding per (agent, channelType). Rebinding to
      // another account should replace the previous one.
      if (
        replaceExistingAgentChannelBinding
        && normalizedAgentId
        && normalizeAgentIdForBinding(binding.agentId || '') === normalizedAgentId
      ) {
        return false;
      }
      // Only remove binding that matches the exact accountId scope
      if (accountId) {
        return binding.match?.accountId !== accountId;
      }
      // No accountId: remove channel-wide binding (legacy)
      return Boolean(binding.match?.accountId);
    })
    : [];

  if (agentId) {
    const match: BindingMatch = { channel: channelType };
    if (accountId) {
      match.accountId = accountId;
    }
    nextBindings.push({ agentId, match });
  }

  return nextBindings.length > 0 ? nextBindings : undefined;
}

function replaceChannelBindings(
  bindings: unknown,
  channelType: string,
  agentId: string | null,
): BindingConfig[] | undefined {
  const nextBindings = Array.isArray(bindings)
    ? [...bindings as BindingConfig[]].filter((binding) => {
      if (!isChannelBinding(binding)) return true;
      return binding.match?.channel !== channelType;
    })
    : [];

  if (agentId) {
    nextBindings.push({ agentId, match: { channel: channelType } });
  }

  return nextBindings.length > 0 ? nextBindings : undefined;
}

async function listExistingAgentIdsOnDisk(): Promise<Set<string>> {
  const ids = new Set<string>();
  const agentsDir = join(getOpenClawConfigDir(), 'agents');

  try {
    if (!(await fileExists(agentsDir))) return ids;
    const entries = await readdir(agentsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) ids.add(entry.name);
    }
  } catch {
    // ignore discovery failures
  }

  return ids;
}

export async function removeAgentRuntimeDirectory(agentId: string): Promise<void> {
  const runtimeDir = join(getOpenClawConfigDir(), 'agents', agentId);
  try {
    await rm(runtimeDir, { recursive: true, force: true });
  } catch (error) {
    logger.warn('Failed to remove agent runtime directory', {
      agentId,
      runtimeDir,
      error: String(error),
    });
  }
}

function trimTrailingSeparators(path: string): string {
  return path.replace(/[\\/]+$/, '');
}

function getManagedWorkspaceDirectory(agent: AgentListEntry): string | null {
  if (agent.id === MAIN_AGENT_ID) return null;

  const configuredWorkspace = expandPath(agent.workspace || `~/.openclaw/workspace-${agent.id}`);
  const managedWorkspace = join(getOpenClawConfigDir(), `workspace-${agent.id}`);
  const normalizedConfigured = trimTrailingSeparators(normalize(configuredWorkspace));
  const normalizedManaged = trimTrailingSeparators(normalize(managedWorkspace));

  return normalizedConfigured === normalizedManaged ? configuredWorkspace : null;
}

export async function removeAgentWorkspaceDirectory(agent: { id: string; workspace?: string }): Promise<void> {
  const workspaceDir = getManagedWorkspaceDirectory(agent as AgentListEntry);
  if (!workspaceDir) {
    logger.warn('Skipping agent workspace deletion for unmanaged path', {
      agentId: agent.id,
      workspace: agent.workspace,
    });
    return;
  }

  try {
    await rm(workspaceDir, { recursive: true, force: true });
  } catch (error) {
    logger.warn('Failed to remove agent workspace directory', {
      agentId: agent.id,
      workspaceDir,
      error: String(error),
    });
  }
}

async function copyBootstrapFiles(sourceWorkspace: string, targetWorkspace: string): Promise<void> {
  await ensureDir(targetWorkspace);

  for (const fileName of AGENT_BOOTSTRAP_FILES) {
    const source = join(sourceWorkspace, fileName);
    const target = join(targetWorkspace, fileName);
    if (!(await fileExists(source)) || (await fileExists(target))) continue;
    await copyFile(source, target);
  }
}

async function copyRuntimeFiles(sourceAgentDir: string, targetAgentDir: string): Promise<void> {
  await ensureDir(targetAgentDir);

  for (const fileName of AGENT_RUNTIME_FILES) {
    const source = join(sourceAgentDir, fileName);
    const target = join(targetAgentDir, fileName);
    if (!(await fileExists(source)) || (await fileExists(target))) continue;
    await copyFile(source, target);
  }
}

async function provisionAgentFilesystem(
  config: AgentConfigDocument,
  agent: AgentListEntry,
  options?: { inheritWorkspace?: boolean },
): Promise<void> {
  const { entries } = normalizeAgentsConfig(config);
  const mainEntry = entries.find((entry) => entry.id === MAIN_AGENT_ID) ?? createImplicitMainEntry(config);
  const sourceWorkspace = expandPath(mainEntry.workspace || getDefaultWorkspacePath(config));
  const targetWorkspace = expandPath(agent.workspace || `~/.openclaw/workspace-${agent.id}`);
  const sourceAgentDir = expandPath(mainEntry.agentDir || getDefaultAgentDirPath(MAIN_AGENT_ID));
  const targetAgentDir = expandPath(agent.agentDir || getDefaultAgentDirPath(agent.id));
  const targetSessionsDir = join(getOpenClawConfigDir(), 'agents', agent.id, 'sessions');

  await ensureDir(targetWorkspace);
  await ensureDir(targetAgentDir);
  await ensureDir(targetSessionsDir);

  // When inheritWorkspace is true, copy the main agent's workspace bootstrap
  // files (SOUL.md, AGENTS.md, etc.) so the new agent inherits the same
  // personality / instructions. When false (default), leave the workspace
  // empty and let OpenClaw Gateway seed the default bootstrap files on startup.
  if (options?.inheritWorkspace && targetWorkspace !== sourceWorkspace) {
    await copyBootstrapFiles(sourceWorkspace, targetWorkspace);
  }
  if (targetAgentDir !== sourceAgentDir) {
    await copyRuntimeFiles(sourceAgentDir, targetAgentDir);
  }
}

export function resolveAccountIdForAgent(agentId: string): string {
  return agentId === MAIN_AGENT_ID ? DEFAULT_ACCOUNT_ID : agentId;
}

function listConfiguredAccountIdsForChannel(config: AgentConfigDocument, channelType: string): string[] {
  const channelSection = config.channels?.[channelType];
  if (!channelSection || channelSection.enabled === false) {
    return [];
  }

  const accounts = channelSection.accounts;
  if (!accounts || typeof accounts !== 'object' || Object.keys(accounts).length === 0) {
    return [DEFAULT_ACCOUNT_ID];
  }

  return Object.keys(accounts)
    .filter(Boolean)
    .sort((a, b) => {
      if (a === DEFAULT_ACCOUNT_ID) return -1;
      if (b === DEFAULT_ACCOUNT_ID) return 1;
      return a.localeCompare(b);
    });
}

async function buildSnapshotFromConfig(config: AgentConfigDocument): Promise<AgentsSnapshot> {
  const { entries, defaultAgentId } = normalizeAgentsConfig(config);
  const configuredChannels = await listConfiguredChannels();
  const { channelToAgent, accountToAgent } = getChannelBindingMap(config.bindings);
  const defaultAgentIdNorm = normalizeAgentIdForBinding(defaultAgentId);
  const channelOwners: Record<string, string> = {};
  const channelAccountOwners: Record<string, string> = {};

  // Build per-agent channel lists from account-scoped bindings
  const agentChannelSets = new Map<string, Set<string>>();

  for (const channelType of configuredChannels) {
    const accountIds = listConfiguredAccountIdsForChannel(config, channelType);
    let primaryOwner: string | undefined;
    const hasExplicitAccountBindingForChannel = accountIds.some((accountId) =>
      accountToAgent.has(`${channelType}:${accountId}`),
    );

    for (const accountId of accountIds) {
      const owner =
        accountToAgent.get(`${channelType}:${accountId}`)
        || (
          !hasExplicitAccountBindingForChannel
            ? channelToAgent.get(channelType)
            : undefined
        );

      if (!owner) {
        continue;
      }

      channelAccountOwners[`${channelType}:${accountId}`] = owner;
      primaryOwner ??= owner;
      const existing = agentChannelSets.get(owner) ?? new Set();
      existing.add(channelType);
      agentChannelSets.set(owner, existing);
    }

    if (!primaryOwner) {
      primaryOwner = channelToAgent.get(channelType) || defaultAgentIdNorm;
      const existing = agentChannelSets.get(primaryOwner) ?? new Set();
      existing.add(channelType);
      agentChannelSets.set(primaryOwner, existing);
    }

    channelOwners[channelType] = primaryOwner;
  }

  const defaultModelConfig = (config.agents as AgentsConfig | undefined)?.defaults?.model;
  const defaultModelRef = resolveModelRef(defaultModelConfig);
  const defaultSkills = normalizeOptionalStringList((config.agents as AgentsConfig | undefined)?.defaults?.skills);
  const agents: AgentSummary[] = entries.map((entry) => {
    const explicitModelRef = resolveModelRef(entry.model);
    const modelSource: AgentSummary['modelSource'] = explicitModelRef ? 'agent' : 'default';
    const entrySkills = normalizeOptionalStringList(entry.skills);
    const skillsSource: AgentSummary['skillsSource'] = entrySkills
      ? 'agent'
      : (defaultSkills ? 'default' : 'none');
    const entryIdNorm = normalizeAgentIdForBinding(entry.id);
    const ownedChannels = agentChannelSets.get(entryIdNorm) ?? new Set<string>();
    const identity = normalizeAgentIdentity(entry.identity);
    return {
      id: entry.id,
      name: entry.name || (entry.id === MAIN_AGENT_ID ? MAIN_AGENT_NAME : entry.id),
      isDefault: entry.id === defaultAgentId,
      modelRef: explicitModelRef || defaultModelRef || null,
      modelSource,
      workspace: entry.workspace || (entry.id === MAIN_AGENT_ID ? getDefaultWorkspacePath(config) : `~/.openclaw/workspace-${entry.id}`),
      mainSessionKey: buildAgentMainSessionKey(config, entry.id),
      channelTypes: configuredChannels
        .filter((ct) => ownedChannels.has(ct))
        .map((channelType) => toUiChannelType(channelType)),
      skills: entrySkills ?? defaultSkills,
      skillsSource,
      ...(identity ? { identity } : {}),
    };
  });

  return {
    agents,
    defaultAgentId,
    defaultModelRef,
    configuredChannelTypes: configuredChannels.map((channelType) => toUiChannelType(channelType)),
    channelOwners,
    channelAccountOwners,
  };
}

export async function listAgentsSnapshot(): Promise<AgentsSnapshot> {
  return withConfigLock(async () => {
    const config = await readOpenClawConfig() as AgentConfigDocument;
    const resolvedState = await resolveAgentStudioState(config);
    if (resolvedState.changed) {
      await writeOpenClawConfig(resolvedState.config);
    }
    return buildSnapshotFromConfig(resolvedState.config);
  });
}

export async function listConfiguredAgentIds(): Promise<string[]> {
  const config = await readOpenClawConfig() as AgentConfigDocument;
  const { entries } = normalizeAgentsConfig(config);
  const ids = [...new Set(entries.map((entry) => entry.id.trim()).filter(Boolean))];
  return ids.length > 0 ? ids : [MAIN_AGENT_ID];
}

export async function createAgent(
  name: string,
  options?: { inheritWorkspace?: boolean },
): Promise<{ snapshot: AgentsSnapshot; createdAgentId: string }> {
  return withConfigLock(async () => {
    const config = await readOpenClawConfig() as AgentConfigDocument;
    const prepared = await prepareCreateAgent(config, name, options);
    await applyPreparedAgentCreate(prepared);
    return {
      snapshot: prepared.snapshot,
      createdAgentId: prepared.createdAgentId,
    };
  });
}

export async function prepareCreateAgent(
  inputConfig: Record<string, unknown>,
  name: string,
  options?: { inheritWorkspace?: boolean },
): Promise<PreparedAgentCreate> {
  const config = cloneConfig(inputConfig);
  await resolveAgentStudioState(config);
  const { agentsConfig, entries, syntheticMain } = normalizeAgentsConfig(config);
  const normalizedName = normalizeAgentName(name);
  const existingIds = new Set(entries.map((entry) => entry.id));
  const diskIds = await listExistingAgentIdsOnDisk();
  let nextId = createAgentIdCandidate();
  let attempts = 0;
  const MAX_ATTEMPTS = 100;

  while (existingIds.has(nextId) || diskIds.has(nextId)) {
    if (++attempts > MAX_ATTEMPTS) {
      throw new Error('Failed to generate a unique agent ID after maximum attempts');
    }
    nextId = createAgentIdCandidate();
  }

  const nextEntries = syntheticMain
    ? [createImplicitMainEntry(config), ...entries.filter((_, index) => index > 0)]
    : [...entries];
  const newAgent: AgentListEntry = {
    id: nextId,
    name: normalizedName,
    workspace: `~/.openclaw/workspace-${nextId}`,
    agentDir: getDefaultAgentDirPath(nextId),
  };

  if (!nextEntries.some((entry) => entry.id === MAIN_AGENT_ID) && syntheticMain) {
    nextEntries.unshift(createImplicitMainEntry(config));
  }
  nextEntries.push(newAgent);

  config.agents = {
    ...agentsConfig,
    list: nextEntries,
  };

  return {
    config,
    createdAgentId: nextId,
    createdAgent: newAgent,
    inheritWorkspace: Boolean(options?.inheritWorkspace),
    snapshot: await buildSnapshotFromConfig(config),
  };
}

export async function provisionPreparedAgentCreate(prepared: PreparedAgentCreate): Promise<void> {
  await provisionAgentFilesystem(prepared.config, prepared.createdAgent, {
    inheritWorkspace: prepared.inheritWorkspace,
  });
}

export async function finalizePreparedAgentCreate(prepared: PreparedAgentCreate): Promise<void> {
  await syncAgentWorkspaceStudioContextFromConfig(prepared.config, prepared.createdAgentId);
  logger.info('Created agent config entry', {
    agentId: prepared.createdAgentId,
    inheritWorkspace: prepared.inheritWorkspace,
  });
}

export async function applyPreparedAgentCreate(prepared: PreparedAgentCreate): Promise<void> {
  await provisionPreparedAgentCreate(prepared);
  await writeOpenClawConfig(prepared.config);
  await finalizePreparedAgentCreate(prepared);
}

export async function updateAgentName(agentId: string, name: string): Promise<AgentsSnapshot> {
  return withConfigLock(async () => {
    const config = await readOpenClawConfig() as AgentConfigDocument;
    const prepared = await prepareAgentNameUpdate(config, agentId, name);
    await applyPreparedAgentNameUpdate(prepared);
    return prepared.snapshot;
  });
}

export async function prepareAgentNameUpdate(
  inputConfig: Record<string, unknown>,
  agentId: string,
  name: string,
): Promise<PreparedAgentNameUpdate> {
  const config = cloneConfig(inputConfig);
  await resolveAgentStudioState(config);
  const { agentsConfig, entries } = normalizeAgentsConfig(config);
  const normalizedName = normalizeAgentName(name);
  const index = entries.findIndex((entry) => entry.id === agentId);
  if (index === -1) {
    throw new Error(`Agent "${agentId}" not found`);
  }

  entries[index] = {
    ...entries[index],
    name: normalizedName,
  };

  config.agents = {
    ...agentsConfig,
    list: entries,
  };

  return {
    agentId,
    config,
    normalizedName,
    snapshot: await buildSnapshotFromConfig(config),
  };
}

export async function finalizePreparedAgentNameUpdate(prepared: PreparedAgentNameUpdate): Promise<void> {
  await syncAgentWorkspaceStudioContextFromConfig(prepared.config, prepared.agentId);
  logger.info('Updated agent name', { agentId: prepared.agentId, name: prepared.normalizedName });
}

export async function applyPreparedAgentNameUpdate(prepared: PreparedAgentNameUpdate): Promise<void> {
  await writeOpenClawConfig(prepared.config);
  await finalizePreparedAgentNameUpdate(prepared);
}

function isValidModelRef(modelRef: string): boolean {
  const firstSlash = modelRef.indexOf('/');
  return firstSlash > 0 && firstSlash < modelRef.length - 1;
}

export async function prepareAgentModelUpdate(
  inputConfig: Record<string, unknown>,
  agentId: string,
  modelRef: string | null,
  options: AgentModelUpdateOptions = {},
): Promise<PreparedAgentModelUpdate> {
  const config = cloneConfig(inputConfig);
  await resolveAgentStudioState(config);
  const { agentsConfig, entries } = normalizeAgentsConfig(config);
  const index = entries.findIndex((entry) => entry.id === agentId);
  if (index === -1) {
    throw new Error(`Agent "${agentId}" not found`);
  }

  const normalizedModelRef = typeof modelRef === 'string' ? modelRef.trim() : '';
  const nextEntry: AgentListEntry = { ...entries[index] };

  if (!normalizedModelRef) {
    delete nextEntry.model;
  } else {
    if (!isValidModelRef(normalizedModelRef)) {
      throw new Error('modelRef must be in "provider/model" format');
    }
    nextEntry.model = { primary: normalizedModelRef };
  }

  entries[index] = nextEntry;
  config.agents = {
    ...agentsConfig,
    list: options.setAsDefault ? applyDefaultAgentSelection(entries, agentId) : entries,
  };

  return {
    agentId,
    config,
    normalizedModelRef: normalizedModelRef || null,
    snapshot: await buildSnapshotFromConfig(config),
  };
}

export async function finalizePreparedAgentModelUpdate(prepared: PreparedAgentModelUpdate): Promise<void> {
  await syncAgentWorkspaceStudioContextFromConfig(prepared.config, prepared.agentId);
  logger.info('Updated agent model', { agentId: prepared.agentId, modelRef: prepared.normalizedModelRef });
}

export async function applyPreparedAgentModelUpdate(prepared: PreparedAgentModelUpdate): Promise<void> {
  await writeOpenClawConfig(prepared.config);
  await finalizePreparedAgentModelUpdate(prepared);
}

export async function updateAgentModel(
  agentId: string,
  modelRef: string | null,
  options: AgentModelUpdateOptions = {},
): Promise<AgentsSnapshot> {
  return withConfigLock(async () => {
    const config = await readOpenClawConfig() as AgentConfigDocument;
    const prepared = await prepareAgentModelUpdate(config, agentId, modelRef, options);
    await applyPreparedAgentModelUpdate(prepared);
    return prepared.snapshot;
  });
}

export async function updateAgentSkills(agentId: string, skills: AgentSkillsUpdate): Promise<AgentsSnapshot> {
  return withConfigLock(async () => {
    const config = await readOpenClawConfig() as AgentConfigDocument;
    const prepared = await prepareAgentSkillsUpdate(config, agentId, skills);
    await applyPreparedAgentSkillsUpdate(prepared);
    return prepared.snapshot;
  });
}

export async function prepareAgentSkillsUpdate(
  inputConfig: Record<string, unknown>,
  agentId: string,
  skills: AgentSkillsUpdate,
): Promise<PreparedAgentSkillsUpdate> {
  const config = cloneConfig(inputConfig);
  await resolveAgentStudioState(config);
  const { agentsConfig, entries } = normalizeAgentsConfig(config);
  const index = entries.findIndex((entry) => entry.id === agentId);
  if (index === -1) {
    throw new Error(`Agent "${agentId}" not found`);
  }

  const nextEntry: AgentListEntry = { ...entries[index] };
  if (skills === null) {
    delete nextEntry.skills;
  } else if (Array.isArray(skills)) {
    nextEntry.skills = normalizeStringList(skills);
  } else {
    throw new Error('skills must be an array or null');
  }

  entries[index] = nextEntry;
  config.agents = {
    ...agentsConfig,
    list: entries,
  };

  return {
    agentId,
    config,
    skills,
    snapshot: await buildSnapshotFromConfig(config),
  };
}

export async function finalizePreparedAgentSkillsUpdate(prepared: PreparedAgentSkillsUpdate): Promise<void> {
  await syncAgentWorkspaceStudioContextFromConfig(prepared.config, prepared.agentId);
  logger.info('Updated agent skills config', {
    agentId: prepared.agentId,
    inherited: prepared.skills === null,
    skillCount: Array.isArray(prepared.skills) ? normalizeStringList(prepared.skills).length : null,
  });
}

export async function applyPreparedAgentSkillsUpdate(prepared: PreparedAgentSkillsUpdate): Promise<void> {
  await writeOpenClawConfig(prepared.config);
  await finalizePreparedAgentSkillsUpdate(prepared);
}

export async function updateAgentDetails(agentId: string, updates: AgentDetailsUpdate): Promise<AgentsSnapshot> {
  return withConfigLock(async () => {
    const config = await readOpenClawConfig() as AgentConfigDocument;
    const prepared = await prepareAgentDetailsUpdate(config, agentId, updates);
    await applyPreparedAgentDetailsUpdate(prepared);
    return prepared.snapshot;
  });
}

export async function prepareAgentDetailsUpdate(
  inputConfig: Record<string, unknown>,
  agentId: string,
  updates: AgentDetailsUpdate,
): Promise<PreparedAgentDetailsUpdate> {
  const config = cloneConfig(inputConfig);
  await resolveAgentStudioState(config);
  const { agentsConfig, entries } = normalizeAgentsConfig(config);
  const index = entries.findIndex((entry) => entry.id === agentId);
  if (index === -1) {
    throw new Error(`Agent "${agentId}" not found`);
  }

  const nextEntry: AgentListEntry = { ...entries[index] };

  if (updates.name !== undefined) {
    nextEntry.name = normalizeAgentName(updates.name);
  }

  if (updates.identity !== undefined) {
    const identity = normalizeAgentIdentity(updates.identity);
    if (identity) {
      nextEntry.identity = identity;
    } else {
      delete nextEntry.identity;
    }
  }

  if (updates.modelRef !== undefined) {
    const normalizedModelRef = typeof updates.modelRef === 'string' ? updates.modelRef.trim() : '';
    if (!normalizedModelRef) {
      delete nextEntry.model;
    } else {
      if (!isValidModelRef(normalizedModelRef)) {
        throw new Error('modelRef must be in "provider/model" format');
      }
      nextEntry.model = { primary: normalizedModelRef };
    }
  }

  if (updates.skills !== undefined) {
    if (updates.skills === null) {
      delete nextEntry.skills;
    } else if (Array.isArray(updates.skills)) {
      nextEntry.skills = normalizeStringList(updates.skills);
    } else {
      throw new Error('skills must be an array or null');
    }
  }

  entries[index] = nextEntry;
  config.agents = {
    ...agentsConfig,
    list: updates.setAsDefault ? applyDefaultAgentSelection(entries, agentId) : entries,
  };

  return {
    agentId,
    config,
    changedKeys: Object.keys(updates),
    snapshot: await buildSnapshotFromConfig(config),
  };
}

export async function finalizePreparedAgentDetailsUpdate(prepared: PreparedAgentDetailsUpdate): Promise<void> {
  await syncAgentWorkspaceStudioContextFromConfig(prepared.config, prepared.agentId);
  logger.info('Updated agent detail config', {
    agentId: prepared.agentId,
    changedKeys: prepared.changedKeys,
  });
}

export async function applyPreparedAgentDetailsUpdate(prepared: PreparedAgentDetailsUpdate): Promise<void> {
  await writeOpenClawConfig(prepared.config);
  await finalizePreparedAgentDetailsUpdate(prepared);
}

export async function deleteAgentConfig(agentId: string): Promise<{ snapshot: AgentsSnapshot; removedEntry: AgentListEntry }> {
  return withConfigLock(async () => {
    const config = await readOpenClawConfig() as AgentConfigDocument;
    const prepared = await prepareAgentDelete(config, agentId);
    await applyPreparedAgentDelete(prepared);
    return { snapshot: prepared.snapshot, removedEntry: prepared.removedEntry };
  });
}

export async function prepareAgentDelete(
  inputConfig: Record<string, unknown>,
  agentId: string,
): Promise<PreparedAgentDelete> {
  if (agentId === MAIN_AGENT_ID) {
    throw new Error('The main role cannot be deleted');
  }

  const config = cloneConfig(inputConfig);
  await resolveAgentStudioState(config);
  const { agentsConfig, entries, defaultAgentId } = normalizeAgentsConfig(config);
  const snapshotBeforeDeletion = await buildSnapshotFromConfig(config);
  const removedEntry = entries.find((entry) => entry.id === agentId);
  const nextEntries = entries.filter((entry) => entry.id !== agentId);
  if (!removedEntry || nextEntries.length === entries.length) {
    throw new Error(`Agent "${agentId}" not found`);
  }

  config.agents = {
    ...agentsConfig,
    list: nextEntries,
  };
  config.bindings = Array.isArray(config.bindings)
    ? config.bindings.filter((binding) => !(isChannelBinding(binding) && binding.agentId === agentId))
    : undefined;

  if (defaultAgentId === agentId && nextEntries.length > 0) {
    config.agents.list = applyDefaultAgentSelection(nextEntries, nextEntries[0].id);
  }

  const normalizedAgentId = normalizeAgentIdForBinding(agentId);
  const legacyAccountId = resolveAccountIdForAgent(agentId);
  const ownedLegacyAccounts = new Set(
    Object.entries(snapshotBeforeDeletion.channelAccountOwners)
      .filter(([channelAccountKey, owner]) => {
        if (owner !== normalizedAgentId) return false;
        const accountId = channelAccountKey.slice(channelAccountKey.indexOf(':') + 1);
        return accountId === legacyAccountId;
      })
      .map(([channelAccountKey]) => channelAccountKey),
  );

  return {
    agentId,
    config,
    removedEntry,
    ownedLegacyAccounts,
    snapshot: await buildSnapshotFromConfig(config),
  };
}

export async function finalizePreparedAgentDelete(prepared: PreparedAgentDelete): Promise<void> {
  await deleteAgentChannelAccounts(prepared.agentId, prepared.ownedLegacyAccounts);
  await removeAgentRuntimeDirectory(prepared.agentId);
  // NOTE: workspace directory is NOT deleted here intentionally.
  // The caller removes it after the config entry is gone so local cleanup
  // matches the persisted state without forcing a gateway process restart.
  logger.info('Deleted agent config entry', { agentId: prepared.agentId });
}

export async function applyPreparedAgentDelete(prepared: PreparedAgentDelete): Promise<void> {
  await writeOpenClawConfig(prepared.config);
  await finalizePreparedAgentDelete(prepared);
}

export async function assignChannelToAgent(agentId: string, channelType: string): Promise<AgentsSnapshot> {
  return withConfigLock(async () => {
    const config = await readOpenClawConfig() as AgentConfigDocument;
    const prepared = await prepareAssignChannelToAgent(config, agentId, channelType);
    await applyPreparedAssignChannelToAgent(prepared);
    return prepared.snapshot;
  });
}

export async function prepareAssignChannelToAgent(
  inputConfig: Record<string, unknown>,
  agentId: string,
  channelType: string,
): Promise<PreparedAgentChannelAssignment> {
  const config = cloneConfig(inputConfig);
  await resolveAgentStudioState(config);
  const { entries } = normalizeAgentsConfig(config);
  if (!entries.some((entry) => entry.id === agentId)) {
    throw new Error(`Agent "${agentId}" not found`);
  }

  const accountId = resolveAccountIdForAgent(agentId);
  config.bindings = upsertBindingsForChannel(config.bindings, channelType, agentId, accountId);
  return {
    agentId,
    channelType,
    accountId,
    config,
    snapshot: await buildSnapshotFromConfig(config),
  };
}

export async function finalizePreparedAssignChannelToAgent(
  prepared: PreparedAgentChannelAssignment,
): Promise<void> {
  logger.info('Assigned channel to agent', {
    agentId: prepared.agentId,
    channelType: prepared.channelType,
    accountId: prepared.accountId,
  });
}

export async function applyPreparedAssignChannelToAgent(
  prepared: PreparedAgentChannelAssignment,
): Promise<void> {
  await writeOpenClawConfig(prepared.config);
  await finalizePreparedAssignChannelToAgent(prepared);
}

export async function assignChannelAccountToAgent(
  agentId: string,
  channelType: string,
  accountId: string,
  options: { replaceExistingAgentChannelBinding?: boolean; clearChannelWideBinding?: boolean } = {},
): Promise<AgentsSnapshot> {
  return withConfigLock(async () => {
    const config = await readOpenClawConfig() as AgentConfigDocument;
    await resolveAgentStudioState(config);
    const { entries } = normalizeAgentsConfig(config);
    if (!entries.some((entry) => entry.id === agentId)) {
      throw new Error(`Agent "${agentId}" not found`);
    }
    if (!accountId.trim()) {
      throw new Error('accountId is required');
    }

    config.bindings = upsertBindingsForChannel(config.bindings, channelType, agentId, accountId.trim(), options);
    await writeOpenClawConfig(config);
    logger.info('Assigned channel account to agent', { agentId, channelType, accountId: accountId.trim() });
    return buildSnapshotFromConfig(config);
  });
}

export async function assignEntireChannelToAgent(
  agentId: string,
  channelType: string,
): Promise<AgentsSnapshot> {
  return withConfigLock(async () => {
    const config = await readOpenClawConfig() as AgentConfigDocument;
    await resolveAgentStudioState(config);
    const { entries } = normalizeAgentsConfig(config);
    if (!entries.some((entry) => entry.id === agentId)) {
      throw new Error(`Agent "${agentId}" not found`);
    }

    config.bindings = replaceChannelBindings(config.bindings, channelType, agentId);
    await writeOpenClawConfig(config);
    logger.info('Assigned entire channel to agent', { agentId, channelType });
    return buildSnapshotFromConfig(config);
  });
}

export async function clearChannelBinding(channelType: string, accountId?: string): Promise<AgentsSnapshot> {
  return withConfigLock(async () => {
    const config = await readOpenClawConfig() as AgentConfigDocument;
    const prepared = await prepareClearChannelBinding(config, channelType, accountId);
    await applyPreparedClearChannelBinding(prepared);
    return prepared.snapshot;
  });
}

export async function prepareClearChannelBinding(
  inputConfig: Record<string, unknown>,
  channelType: string,
  accountId?: string,
): Promise<PreparedChannelBindingClear> {
  const config = cloneConfig(inputConfig);
  await resolveAgentStudioState(config);
  config.bindings = upsertBindingsForChannel(config.bindings, channelType, null, accountId);
  return {
    channelType,
    accountId,
    config,
    snapshot: await buildSnapshotFromConfig(config),
  };
}

export async function finalizePreparedClearChannelBinding(
  prepared: PreparedChannelBindingClear,
): Promise<void> {
  logger.info('Cleared channel binding', {
    channelType: prepared.channelType,
    accountId: prepared.accountId,
  });
}

export async function applyPreparedClearChannelBinding(
  prepared: PreparedChannelBindingClear,
): Promise<void> {
  await writeOpenClawConfig(prepared.config);
  await finalizePreparedClearChannelBinding(prepared);
}

export async function clearAllBindingsForChannel(channelType: string): Promise<void> {
  return withConfigLock(async () => {
    const config = await readOpenClawConfig() as AgentConfigDocument;
    await resolveAgentStudioState(config);
    if (!Array.isArray(config.bindings)) return;

    const nextBindings = config.bindings.filter((binding) => {
      if (!isChannelBinding(binding)) return true;
      return binding.match?.channel !== channelType;
    });

    config.bindings = nextBindings.length > 0 ? nextBindings : undefined;
    await writeOpenClawConfig(config);
    logger.info('Cleared all bindings for channel', { channelType });
  });
}
