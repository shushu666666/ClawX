import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const originalPlatform = process.platform;

const { mockExec } = vi.hoisted(() => ({
  mockExec: vi.fn(),
}));

vi.mock('child_process', () => ({
  exec: mockExec,
  default: {
    exec: mockExec,
  },
}));

vi.mock('@electron/utils/agent-config', () => ({
  assignChannelToAgent: vi.fn(),
  clearChannelBinding: vi.fn(),
  createAgent: vi.fn(),
  deleteAgentConfig: vi.fn(),
  finalizePreparedAgentCreate: vi.fn(),
  finalizePreparedAgentDelete: vi.fn(),
  finalizePreparedAgentDetailsUpdate: vi.fn(),
  finalizePreparedAgentModelUpdate: vi.fn(),
  finalizePreparedAgentNameUpdate: vi.fn(),
  finalizePreparedAgentSkillsUpdate: vi.fn(),
  finalizePreparedAssignChannelToAgent: vi.fn(),
  finalizePreparedClearChannelBinding: vi.fn(),
  isAgentPromptFileName: vi.fn((value: string) => ['SOUL.md', 'AGENTS.md', 'IDENTITY.md', 'USER.md'].includes(value)),
  listAgentsSnapshot: vi.fn(),
  prepareAgentDelete: vi.fn(),
  prepareAgentDetailsUpdate: vi.fn(),
  prepareAgentNameUpdate: vi.fn(),
  prepareAgentModelUpdate: vi.fn(),
  prepareAgentSkillsUpdate: vi.fn(),
  prepareAssignChannelToAgent: vi.fn(),
  prepareClearChannelBinding: vi.fn(),
  prepareCreateAgent: vi.fn(),
  provisionPreparedAgentCreate: vi.fn(),
  readAgentPromptFile: vi.fn(),
  removeAgentRuntimeDirectory: vi.fn(),
  removeAgentWorkspaceDirectory: vi.fn(),
  resolveAccountIdForAgent: vi.fn(),
  updateAgentDetails: vi.fn(),
  updateAgentModel: vi.fn(),
  updateAgentSkills: vi.fn(),
  updateAgentName: vi.fn(),
  writeAgentPromptFile: vi.fn(),
}));

vi.mock('@electron/utils/channel-config', () => ({
  deleteChannelAccountConfig: vi.fn(),
}));

vi.mock('@electron/utils/openclaw-auth', () => ({
  getOpenClawProvidersConfig: vi.fn(),
  sanitizeOpenClawConfig: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@electron/services/providers/provider-runtime-sync', () => ({
  syncAgentModelRefToRuntime: vi.fn(),
  syncAgentModelOverrideToRuntime: vi.fn(),
  syncAllProviderAuthToRuntime: vi.fn(),
}));

vi.mock('@electron/api/route-utils', () => ({
  parseJsonBody: vi.fn(),
  sendJson: vi.fn(),
  isGatewayTransitioning: vi.fn(() => false),
}));

import {
  createAgent,
  deleteAgentConfig,
  finalizePreparedAgentCreate,
  finalizePreparedAgentDelete,
  finalizePreparedAgentDetailsUpdate,
  finalizePreparedAgentModelUpdate,
  finalizePreparedAgentSkillsUpdate,
  listAgentsSnapshot,
  prepareAgentDelete,
  prepareAgentDetailsUpdate,
  prepareAgentModelUpdate,
  prepareAgentSkillsUpdate,
  prepareCreateAgent,
  provisionPreparedAgentCreate,
  readAgentPromptFile,
  removeAgentWorkspaceDirectory,
  updateAgentDetails,
  updateAgentModel,
  updateAgentSkills,
  writeAgentPromptFile,
} from '@electron/utils/agent-config';
import {
  syncAgentModelRefToRuntime,
  syncAgentModelOverrideToRuntime,
  syncAllProviderAuthToRuntime,
} from '@electron/services/providers/provider-runtime-sync';
import { getOpenClawProvidersConfig } from '@electron/utils/openclaw-auth';
import { isGatewayTransitioning, parseJsonBody, sendJson } from '@electron/api/route-utils';

function setPlatform(platform: string): void {
  Object.defineProperty(process, 'platform', { value: platform, writable: true });
}

function emptyAgentsSnapshot() {
  return {
    agents: [],
    defaultAgentId: 'main',
    defaultModelRef: null,
    configuredChannelTypes: [],
    channelOwners: {},
    channelAccountOwners: {},
  };
}

describe('restartGatewayForAgentDeletion', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.resetModules();
    mockExec.mockImplementation((_cmd: string, _opts: object, cb: (err: Error | null, stdout: string) => void) => {
      cb(null, '');
      return {} as never;
    });
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform, writable: true });
  });

  it('uses taskkill tree strategy on Windows when gateway pid is known', async () => {
    setPlatform('win32');
    const { restartGatewayForAgentDeletion } = await import('@electron/api/routes/agents');

    let state = 'running';
    mockExec.mockImplementation((_cmd: string, cb: (err: Error | null, stdout: string) => void) => {
      state = 'stopped';
      cb(null, '');
      return {} as never;
    });

    const start = vi.fn().mockImplementation(async () => {
      state = 'running';
    });
    const getStatus = vi.fn(() => ({ state, pid: 4321, port: 18789 }));

    await restartGatewayForAgentDeletion({
      gatewayManager: {
        getStatus,
        start,
      },
    } as never);

    expect(mockExec).toHaveBeenCalledWith(
      'taskkill /F /PID 4321 /T',
      expect.any(Function),
    );
    expect(start).toHaveBeenCalledTimes(1);
  });
});

describe('handleAgentRoutes create flow', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.resetModules();
  });

  it('hot-patches role creation before returning success when the gateway is running', async () => {
    const { handleAgentRoutes } = await import('@electron/api/routes/agents');

    vi.mocked(parseJsonBody).mockResolvedValue({
      name: 'Writer',
      inheritWorkspace: false,
    });
    vi.mocked(prepareCreateAgent).mockResolvedValue({
      createdAgentId: 'writer',
      createdAgent: {
        id: 'writer',
        name: 'Writer',
      },
      config: {
        agents: {
          list: [{ id: 'writer', name: 'Writer' }],
        },
      },
      inheritWorkspace: false,
      snapshot: emptyAgentsSnapshot(),
    } as never);
    vi.mocked(provisionPreparedAgentCreate).mockResolvedValue(undefined);
    vi.mocked(finalizePreparedAgentCreate).mockResolvedValue(undefined);

    let synced = false;
    vi.mocked(syncAllProviderAuthToRuntime).mockImplementation(async () => {
      await Promise.resolve();
      synced = true;
    });
    vi.mocked(sendJson).mockImplementation((_res, _status, body) => {
      expect(synced).toBe(true);
      expect(body).toMatchObject({ success: true, createdAgentId: 'writer' });
    });
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        hash: 'hash-1',
        config: {
          agents: {
            list: [],
          },
        },
      })
      .mockResolvedValueOnce({ ok: true });

    await handleAgentRoutes(
      { method: 'POST' } as never,
      {} as never,
      new URL('http://localhost/api/agents'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          rpc,
          debouncedReload: vi.fn(),
        },
      } as never,
    );

    expect(rpc).toHaveBeenNthCalledWith(1, 'config.get', {}, 15000);
    expect(rpc).toHaveBeenNthCalledWith(
      2,
      'config.patch',
      {
        baseHash: 'hash-1',
        raw: JSON.stringify({
          agents: {
            list: [{ id: 'writer', name: 'Writer' }],
          },
        }),
      },
      15000,
    );
    expect(createAgent).not.toHaveBeenCalled();
    expect(provisionPreparedAgentCreate).toHaveBeenCalledTimes(1);
    expect(finalizePreparedAgentCreate).toHaveBeenCalledTimes(1);
    expect(syncAllProviderAuthToRuntime).toHaveBeenCalledTimes(1);
    expect(updateAgentSkills).not.toHaveBeenCalled();
  });
});

describe('handleAgentRoutes skills flow', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.resetModules();
  });

  it('hot-patches role skills without scheduling a gateway reload', async () => {
    const { handleAgentRoutes } = await import('@electron/api/routes/agents');
    const debouncedReload = vi.fn();

    vi.mocked(parseJsonBody).mockResolvedValue({
      skills: ['search-docs', 'search-docs', ' policy '],
    });
    vi.mocked(prepareAgentSkillsUpdate).mockResolvedValue({
      agentId: 'main',
      skills: ['search-docs', 'policy'],
      config: {
        agents: {
          list: [{ id: 'main', skills: ['search-docs', 'policy'] }],
        },
      },
      snapshot: emptyAgentsSnapshot(),
    } as never);
    vi.mocked(finalizePreparedAgentSkillsUpdate).mockResolvedValue(undefined);
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        hash: 'hash-1',
        config: {
          agents: {
            list: [{ id: 'main' }],
          },
        },
      })
      .mockResolvedValueOnce({ ok: true });

    await handleAgentRoutes(
      { method: 'PUT' } as never,
      {} as never,
      new URL('http://localhost/api/agents/main/skills'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          rpc,
          debouncedReload,
        },
      } as never,
    );

    expect(prepareAgentSkillsUpdate).toHaveBeenCalledWith(
      { agents: { list: [{ id: 'main' }] } },
      'main',
      ['search-docs', 'policy'],
    );
    expect(rpc).toHaveBeenNthCalledWith(
      2,
      'config.patch',
      {
        baseHash: 'hash-1',
        raw: JSON.stringify({
          agents: {
            list: [{ id: 'main', skills: ['search-docs', 'policy'] }],
          },
        }),
      },
      15000,
    );
    expect(updateAgentSkills).not.toHaveBeenCalled();
    expect(finalizePreparedAgentSkillsUpdate).toHaveBeenCalledTimes(1);
    expect(debouncedReload).not.toHaveBeenCalled();
    expect(sendJson).toHaveBeenCalledWith(
      expect.anything(),
      200,
      expect.objectContaining({ success: true }),
    );
  });

  it('returns 409 for role skills updates while the gateway is transitioning', async () => {
    const { handleAgentRoutes } = await import('@electron/api/routes/agents');

    vi.mocked(isGatewayTransitioning).mockReturnValue(true);

    await handleAgentRoutes(
      { method: 'PUT' } as never,
      {} as never,
      new URL('http://localhost/api/agents/main/skills'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'starting' }),
          debouncedReload: vi.fn(),
        },
      } as never,
    );

    expect(updateAgentSkills).not.toHaveBeenCalled();
    expect(sendJson).toHaveBeenCalledWith(
      expect.anything(),
      409,
      expect.objectContaining({ success: false }),
    );
  });
});

describe('handleAgentRoutes prompt file flow', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.resetModules();
  });

  it('reads and writes prompt files through the gateway when running', async () => {
    const { handleAgentRoutes } = await import('@electron/api/routes/agents');
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        agentId: 'main',
        workspace: 'C:/Users/test/.openclaw/workspace',
        file: {
          content: 'soul content',
          missing: false,
        },
      })
      .mockResolvedValueOnce({
        agentId: 'main',
        workspace: 'C:/Users/test/.openclaw/workspace',
        file: {
          content: 'updated soul',
          missing: false,
        },
      });

    await handleAgentRoutes(
      { method: 'GET' } as never,
      {} as never,
      new URL('http://localhost/api/agents/main/prompt-files/SOUL.md'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          rpc,
        },
      } as never,
    );

    vi.mocked(parseJsonBody).mockResolvedValue({ content: 'updated soul' });

    await handleAgentRoutes(
      { method: 'PUT' } as never,
      {} as never,
      new URL('http://localhost/api/agents/main/prompt-files/SOUL.md'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          rpc,
        },
      } as never,
    );

    expect(rpc).toHaveBeenNthCalledWith(1, 'agents.files.get', { agentId: 'main', name: 'SOUL.md' }, 15000);
    expect(rpc).toHaveBeenNthCalledWith(2, 'agents.files.set', { agentId: 'main', name: 'SOUL.md', content: 'updated soul' }, 15000);
    expect(readAgentPromptFile).not.toHaveBeenCalled();
    expect(writeAgentPromptFile).not.toHaveBeenCalled();
    expect(sendJson).toHaveBeenLastCalledWith(
      expect.anything(),
      200,
      expect.objectContaining({ success: true, content: 'updated soul' }),
    );
  });

  it('uses local prompt file helpers when the gateway is stopped', async () => {
    const { handleAgentRoutes } = await import('@electron/api/routes/agents');
    vi.mocked(readAgentPromptFile).mockResolvedValue({
      agentId: 'main',
      name: 'USER.md',
      workspace: 'C:/Users/test/.openclaw/workspace',
      content: 'user prefs',
      missing: false,
    });
    vi.mocked(writeAgentPromptFile).mockResolvedValue({
      agentId: 'main',
      name: 'USER.md',
      workspace: 'C:/Users/test/.openclaw/workspace',
      content: 'updated prefs',
      missing: false,
    });

    await handleAgentRoutes(
      { method: 'GET' } as never,
      {} as never,
      new URL('http://localhost/api/agents/main/prompt-files/USER.md'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'stopped' }),
          rpc: vi.fn(),
        },
      } as never,
    );

    vi.mocked(parseJsonBody).mockResolvedValue({ content: 'updated prefs' });
    await handleAgentRoutes(
      { method: 'PUT' } as never,
      {} as never,
      new URL('http://localhost/api/agents/main/prompt-files/USER.md'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'stopped' }),
          rpc: vi.fn(),
        },
      } as never,
    );

    expect(readAgentPromptFile).toHaveBeenCalledWith('main', 'USER.md');
    expect(writeAgentPromptFile).toHaveBeenCalledWith('main', 'USER.md', 'updated prefs');
  });

  it('rejects unsupported prompt files', async () => {
    const { handleAgentRoutes } = await import('@electron/api/routes/agents');

    await handleAgentRoutes(
      { method: 'GET' } as never,
      {} as never,
      new URL('http://localhost/api/agents/main/prompt-files/SECRET.md'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          rpc: vi.fn(),
        },
      } as never,
    );

    expect(sendJson).toHaveBeenCalledWith(
      expect.anything(),
      400,
      expect.objectContaining({ success: false }),
    );
  });
});

describe('handleAgentRoutes details flow', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.resetModules();
  });

  it('hot-patches role details without scheduling a gateway reload', async () => {
    const { handleAgentRoutes } = await import('@electron/api/routes/agents');
    const debouncedReload = vi.fn();

    vi.mocked(parseJsonBody).mockResolvedValue({
      name: 'Main Role',
      identity: { emoji: '✨', avatar: ' https://example.com/a.png ' },
      modelRef: null,
      setAsDefault: true,
      skills: ['search-docs', ' policy '],
    });
    vi.mocked(prepareAgentDetailsUpdate).mockResolvedValue({
      agentId: 'main',
      changedKeys: ['name', 'identity', 'modelRef', 'setAsDefault', 'skills'],
      config: {
        agents: {
          list: [{ id: 'main', name: 'Main Role', default: true, skills: ['search-docs', 'policy'] }],
        },
      },
      snapshot: emptyAgentsSnapshot(),
    } as never);
    vi.mocked(finalizePreparedAgentDetailsUpdate).mockResolvedValue(undefined);
    vi.mocked(syncAllProviderAuthToRuntime).mockResolvedValue(undefined);
    vi.mocked(syncAgentModelOverrideToRuntime).mockResolvedValue(undefined);
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        hash: 'hash-1',
        config: {
          agents: {
            list: [{ id: 'main' }],
          },
        },
      })
      .mockResolvedValueOnce({ ok: true });

    await handleAgentRoutes(
      { method: 'PUT' } as never,
      {} as never,
      new URL('http://localhost/api/agents/main/details'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          rpc,
          debouncedReload,
        },
      } as never,
    );

    expect(prepareAgentDetailsUpdate).toHaveBeenCalledWith({ agents: { list: [{ id: 'main' }] } }, 'main', {
      name: 'Main Role',
      identity: { emoji: '✨', avatar: 'https://example.com/a.png' },
      modelRef: null,
      setAsDefault: true,
      skills: ['search-docs', 'policy'],
    });
    expect(syncAgentModelOverrideToRuntime).toHaveBeenCalledWith('main');
    expect(updateAgentDetails).not.toHaveBeenCalled();
    expect(finalizePreparedAgentDetailsUpdate).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenNthCalledWith(
      2,
      'config.patch',
      {
        baseHash: 'hash-1',
        raw: JSON.stringify({
          agents: {
            list: [{ id: 'main', name: 'Main Role', default: true, skills: ['search-docs', 'policy'] }],
          },
        }),
      },
      15000,
    );
    expect(debouncedReload).not.toHaveBeenCalled();
    expect(sendJson).toHaveBeenCalledWith(
      expect.anything(),
      200,
      expect.objectContaining({ success: true }),
    );
  });

  it('uses agents.update for basic role details covered by the Gateway domain API', async () => {
    const { handleAgentRoutes } = await import('@electron/api/routes/agents');
    const debouncedReload = vi.fn();

    vi.mocked(parseJsonBody).mockResolvedValue({
      name: 'Main Role',
      identity: { emoji: '✨', avatar: ' https://example.com/a.png ' },
      modelRef: 'moonshot/kimi-k2.5',
    });
    vi.mocked(listAgentsSnapshot).mockResolvedValue(emptyAgentsSnapshot() as never);
    vi.mocked(syncAllProviderAuthToRuntime).mockResolvedValue(undefined);
    vi.mocked(syncAgentModelOverrideToRuntime).mockResolvedValue(undefined);
    const rpc = vi.fn().mockResolvedValueOnce({ ok: true });

    await handleAgentRoutes(
      { method: 'PUT' } as never,
      {} as never,
      new URL('http://localhost/api/agents/main/details'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          rpc,
          debouncedReload,
        },
      } as never,
    );

    expect(rpc).toHaveBeenCalledWith(
      'agents.update',
      {
        agentId: 'main',
        name: 'Main Role',
        emoji: '✨',
        avatar: 'https://example.com/a.png',
        model: 'moonshot/kimi-k2.5',
      },
      15000,
    );
    expect(prepareAgentDetailsUpdate).not.toHaveBeenCalled();
    expect(updateAgentDetails).not.toHaveBeenCalled();
    expect(finalizePreparedAgentDetailsUpdate).not.toHaveBeenCalled();
    expect(debouncedReload).not.toHaveBeenCalled();
    expect(sendJson).toHaveBeenCalledWith(
      expect.anything(),
      200,
      expect.objectContaining({ success: true }),
    );
  });
});

describe('handleAgentRoutes delete flow', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.resetModules();
  });

  it('deletes the role without restarting the gateway and still removes the workspace', async () => {
    const { handleAgentRoutes } = await import('@electron/api/routes/agents');

    vi.mocked(prepareAgentDelete).mockResolvedValue({
      agentId: 'role',
      config: {
        agents: {
          list: [{ id: 'main', default: true }],
        },
        bindings: undefined,
      },
      ownedLegacyAccounts: new Set(),
      snapshot: emptyAgentsSnapshot(),
      removedEntry: {
        id: 'role',
        workspace: '/tmp/workspace-role',
      },
    } as never);
    vi.mocked(finalizePreparedAgentDelete).mockResolvedValue(undefined);
    vi.mocked(removeAgentWorkspaceDirectory).mockResolvedValue(undefined);
    const gatewayStart = vi.fn().mockResolvedValue(undefined);
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        hash: 'hash-1',
        config: {
          agents: {
            list: [{ id: 'main' }, { id: 'role', workspace: '/tmp/workspace-role' }],
          },
          bindings: [{ agentId: 'role', match: { channel: 'wechat' } }],
          skills: {
            entries: {
              'desearch-web-search': {
                apiKey: '__OPENCLAW_REDACTED__',
              },
            },
          },
        },
      })
      .mockResolvedValueOnce({ ok: true });

    await handleAgentRoutes(
      { method: 'DELETE' } as never,
      {} as never,
      new URL('http://localhost/api/agents/role'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running', pid: 4321, port: 18789 }),
          start: gatewayStart,
          rpc,
        },
      } as never,
    );

    expect(deleteAgentConfig).not.toHaveBeenCalled();
    expect(finalizePreparedAgentDelete).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenNthCalledWith(
      2,
      'agents.delete',
      {
        agentId: 'role',
        deleteFiles: false,
      },
      15000,
    );
    expect(gatewayStart).not.toHaveBeenCalled();
    expect(removeAgentWorkspaceDirectory).toHaveBeenCalledWith({
      id: 'role',
      workspace: '/tmp/workspace-role',
    });
    expect(sendJson).toHaveBeenCalledWith(
      expect.anything(),
      200,
      expect.objectContaining({ success: true }),
    );
  });
});

describe('handleAgentRoutes model refresh flow', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.resetModules();
  });

  it('uses agents.update for model switches covered by the Gateway domain API', async () => {
    const { handleAgentRoutes } = await import('@electron/api/routes/agents');

    vi.mocked(parseJsonBody).mockResolvedValue({ modelRef: 'moonshot/kimi-k2.5' });
    vi.mocked(listAgentsSnapshot).mockResolvedValue(emptyAgentsSnapshot() as never);
    vi.mocked(syncAllProviderAuthToRuntime).mockResolvedValue(undefined);
    vi.mocked(syncAgentModelOverrideToRuntime).mockResolvedValue(undefined);

    const rpc = vi.fn().mockResolvedValueOnce({ ok: true });

    await handleAgentRoutes(
      { method: 'PUT' } as never,
      {} as never,
      new URL('http://localhost/api/agents/main/model'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          rpc,
          debouncedReload: vi.fn(),
        },
      } as never,
    );

    expect(rpc).toHaveBeenCalledWith(
      'agents.update',
      { agentId: 'main', model: 'moonshot/kimi-k2.5' },
      15000,
    );
    expect(prepareAgentModelUpdate).not.toHaveBeenCalled();
    expect(finalizePreparedAgentModelUpdate).not.toHaveBeenCalled();
    expect(updateAgentModel).not.toHaveBeenCalled();
  });

  it('sends null fields when hot-patching a cleared model override', async () => {
    const { handleAgentRoutes } = await import('@electron/api/routes/agents');

    vi.mocked(parseJsonBody).mockResolvedValue({ modelRef: null });
    vi.mocked(prepareAgentModelUpdate).mockResolvedValue({
      agentId: 'main',
      config: {
        agents: {
          list: [{ id: 'main' }],
        },
      },
      normalizedModelRef: null,
      snapshot: emptyAgentsSnapshot(),
    } as never);
    vi.mocked(syncAllProviderAuthToRuntime).mockResolvedValue(undefined);
    vi.mocked(syncAgentModelOverrideToRuntime).mockResolvedValue(undefined);

    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        hash: 'hash-1',
        config: {
          agents: {
            list: [{ id: 'main', model: { primary: 'moonshot/kimi-k2.5' } }],
          },
        },
      })
      .mockResolvedValueOnce({ ok: true });

    await handleAgentRoutes(
      { method: 'PUT' } as never,
      {} as never,
      new URL('http://localhost/api/agents/main/model'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          rpc,
          debouncedReload: vi.fn(),
        },
      } as never,
    );

    expect(rpc).toHaveBeenNthCalledWith(
      2,
      'config.patch',
      {
        baseHash: 'hash-1',
        raw: JSON.stringify({
          agents: {
            list: [{ id: 'main', model: null }],
          },
        }),
      },
      15000,
    );
    expect(finalizePreparedAgentModelUpdate).toHaveBeenCalledTimes(1);
    expect(updateAgentModel).not.toHaveBeenCalled();
  });

  it('returns an error without local fallback when gateway config.patch fails', async () => {
    const { handleAgentRoutes } = await import('@electron/api/routes/agents');

    vi.mocked(parseJsonBody).mockResolvedValue({ modelRef: null });
    vi.mocked(prepareAgentModelUpdate).mockResolvedValue({
      agentId: 'main',
      config: {
        agents: {
          list: [{ id: 'main' }],
        },
      },
      normalizedModelRef: null,
      snapshot: {
        agents: [],
        defaultAgentId: 'main',
        defaultModelRef: null,
        configuredChannelTypes: [],
        channelOwners: {},
        channelAccountOwners: {},
      },
      studioByAgentId: {},
      studioStateChanged: false,
    } as never);
    vi.mocked(syncAllProviderAuthToRuntime).mockResolvedValue(undefined);
    vi.mocked(syncAgentModelOverrideToRuntime).mockResolvedValue(undefined);

    const debouncedReload = vi.fn();
    const restart = vi.fn();
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        hash: 'hash-1',
        config: {
          agents: {
            list: [{ id: 'main', model: { primary: 'moonshot/kimi-k2.5' } }],
          },
        },
      })
      .mockRejectedValueOnce(new Error('patch failed'));

    await handleAgentRoutes(
      { method: 'PUT' } as never,
      {} as never,
      new URL('http://localhost/api/agents/main/model'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          rpc,
          debouncedReload,
          restart,
        },
      } as never,
    );

    expect(updateAgentModel).not.toHaveBeenCalled();
    expect(finalizePreparedAgentModelUpdate).not.toHaveBeenCalled();
    expect(debouncedReload).not.toHaveBeenCalled();
    expect(restart).not.toHaveBeenCalled();
    expect(sendJson).toHaveBeenCalledWith(
      expect.anything(),
      500,
      expect.objectContaining({ success: false }),
    );
  });

  it('syncs the runtime model without patching Gateway config', async () => {
    const { handleAgentRoutes } = await import('@electron/api/routes/agents');

    vi.mocked(parseJsonBody).mockResolvedValue({ modelRef: 'moonshot/kimi-k2.5' });
    vi.mocked(prepareAgentModelUpdate).mockResolvedValue({
      agentId: 'main',
      config: {
        agents: {
          list: [{ id: 'main', model: { primary: 'moonshot/kimi-k2.5' } }],
        },
      },
      normalizedModelRef: 'moonshot/kimi-k2.5',
      snapshot: {
        agents: [],
        defaultAgentId: 'main',
        defaultModelRef: 'moonshot/kimi-k2.5',
        configuredChannelTypes: [],
        channelOwners: {},
        channelAccountOwners: {},
      },
      studioByAgentId: {},
      studioStateChanged: false,
    } as never);
    vi.mocked(syncAllProviderAuthToRuntime).mockResolvedValue(undefined);
    vi.mocked(syncAgentModelRefToRuntime).mockResolvedValue(undefined);
    vi.mocked(getOpenClawProvidersConfig).mockResolvedValue({
      providers: {
        moonshot: {
          baseUrl: 'https://api.moonshot.cn/v1',
          api: 'openai-completions',
          models: [{ id: 'kimi-k2.5', name: 'kimi-k2.5', api: 'openai-completions' }],
        },
      },
    } as never);

    const debouncedReload = vi.fn();
    const restart = vi.fn();
    const rpc = vi.fn();

    await handleAgentRoutes(
      { method: 'PUT' } as never,
      {} as never,
      new URL('http://localhost/api/agents/main/model/runtime'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          rpc,
          debouncedReload,
          restart,
        },
      } as never,
    );

    expect(syncAllProviderAuthToRuntime).toHaveBeenCalledTimes(1);
    expect(syncAgentModelRefToRuntime).toHaveBeenCalledWith('main', 'moonshot/kimi-k2.5');
    expect(rpc).not.toHaveBeenCalled();
    expect(finalizePreparedAgentModelUpdate).not.toHaveBeenCalled();
    expect(updateAgentModel).not.toHaveBeenCalled();
    expect(debouncedReload).not.toHaveBeenCalled();
    expect(restart).not.toHaveBeenCalled();
  });
});
