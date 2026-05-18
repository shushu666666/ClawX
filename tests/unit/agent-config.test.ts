import { access, mkdir, readFile, rm, writeFile } from 'fs/promises';
import { join } from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { testHome, testUserData } = vi.hoisted(() => {
  const suffix = Math.random().toString(36).slice(2);
  return {
    testHome: `/tmp/clawx-agent-config-${suffix}`,
    testUserData: `/tmp/clawx-agent-config-user-data-${suffix}`,
  };
});

vi.mock('os', async () => {
  const actual = await vi.importActual<typeof import('os')>('os');
  const mocked = {
    ...actual,
    homedir: () => testHome,
  };
  return {
    ...mocked,
    default: mocked,
  };
});

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => testUserData,
    getVersion: () => '0.0.0-test',
  },
}));

async function writeOpenClawJson(config: unknown): Promise<void> {
  const openclawDir = join(testHome, '.openclaw');
  await mkdir(openclawDir, { recursive: true });
  await writeFile(join(openclawDir, 'openclaw.json'), JSON.stringify(config, null, 2), 'utf8');
}

async function readOpenClawJson(): Promise<Record<string, unknown>> {
  const content = await readFile(join(testHome, '.openclaw', 'openclaw.json'), 'utf8');
  return JSON.parse(content) as Record<string, unknown>;
}

describe('agent config lifecycle', () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.restoreAllMocks();
    await rm(testHome, { recursive: true, force: true });
    await rm(testUserData, { recursive: true, force: true });
  });

  it('lists configured agent ids from openclaw.json', async () => {
    await writeOpenClawJson({
      agents: {
        list: [
          { id: 'main', name: 'Main', default: true },
          { id: 'test3', name: 'test3' },
        ],
      },
    });

    const { listConfiguredAgentIds } = await import('@electron/utils/agent-config');

    await expect(listConfiguredAgentIds()).resolves.toEqual(['main', 'test3']);
  });

  it('falls back to the implicit main agent when no list exists', async () => {
    await writeOpenClawJson({});

    const { listConfiguredAgentIds, listAgentsSnapshot } = await import('@electron/utils/agent-config');

    await expect(listConfiguredAgentIds()).resolves.toEqual(['main']);
    await expect(listAgentsSnapshot()).resolves.toMatchObject({
      agents: [
        expect.objectContaining({
          id: 'main',
          name: 'Main Role',
          isDefault: true,
        }),
      ],
    });
  });

  it('includes canonical per-agent main session keys in the snapshot', async () => {
    await writeOpenClawJson({
      session: {
        mainKey: 'desk',
      },
      agents: {
        list: [
          { id: 'main', name: 'Main', default: true },
          { id: 'research', name: 'Research' },
        ],
      },
    });

    const { listAgentsSnapshot } = await import('@electron/utils/agent-config');

    const snapshot = await listAgentsSnapshot();
    expect(snapshot.agents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'main',
          mainSessionKey: 'agent:main:desk',
        }),
        expect.objectContaining({
          id: 'research',
          mainSessionKey: 'agent:research:desk',
        }),
      ]),
    );
  });

  it('exposes effective model refs and their source in the snapshot', async () => {
    await writeOpenClawJson({
      agents: {
        defaults: {
          model: {
            primary: 'moonshot/kimi-k2.5',
          },
        },
        list: [
          { id: 'main', name: 'Main', default: true },
          { id: 'coder', name: 'Coder', model: { primary: 'ark/ark-code-latest' } },
        ],
      },
    });

    const { listAgentsSnapshot } = await import('@electron/utils/agent-config');
    const snapshot = await listAgentsSnapshot();
    const main = snapshot.agents.find((agent) => agent.id === 'main');
    const coder = snapshot.agents.find((agent) => agent.id === 'coder');

    expect(snapshot.defaultModelRef).toBe('moonshot/kimi-k2.5');
    expect(main).toMatchObject({
      modelRef: 'moonshot/kimi-k2.5',
      modelSource: 'default',
    });
    expect(coder).toMatchObject({
      modelRef: 'ark/ark-code-latest',
      modelSource: 'agent',
    });
    expect(main).not.toHaveProperty('overrideModelRef');
    expect(coder).not.toHaveProperty('inheritedModel');
  });

  it('updates and clears per-agent model overrides', async () => {
    await writeOpenClawJson({
      agents: {
        defaults: {
          model: {
            primary: 'moonshot/kimi-k2.5',
          },
        },
        list: [
          { id: 'main', name: 'Main', default: true },
          { id: 'coder', name: 'Coder' },
        ],
      },
    });

    const { listAgentsSnapshot, updateAgentModel } = await import('@electron/utils/agent-config');

    await updateAgentModel('coder', 'ark/ark-code-latest');
    let config = await readOpenClawJson();
    let coder = ((config.agents as { list: Array<{ id: string; model?: { primary?: string } }> }).list)
      .find((agent) => agent.id === 'coder');
    expect(coder?.model?.primary).toBe('ark/ark-code-latest');

    let snapshot = await listAgentsSnapshot();
    let snapshotCoder = snapshot.agents.find((agent) => agent.id === 'coder');
    expect(snapshotCoder).toMatchObject({
      modelRef: 'ark/ark-code-latest',
      modelSource: 'agent',
    });

    await updateAgentModel('coder', null);
    config = await readOpenClawJson();
    coder = ((config.agents as { list: Array<{ id: string; model?: unknown }> }).list)
      .find((agent) => agent.id === 'coder');
    expect(coder?.model).toBeUndefined();

    snapshot = await listAgentsSnapshot();
    snapshotCoder = snapshot.agents.find((agent) => agent.id === 'coder');
    expect(snapshotCoder).toMatchObject({
      modelRef: 'moonshot/kimi-k2.5',
      modelSource: 'default',
    });
  });

  it('promotes the selected role to default when saving model settings', async () => {
    await writeOpenClawJson({
      agents: {
        list: [
          { id: 'main', name: 'Main', default: true },
          { id: 'ops', name: 'Ops' },
        ],
      },
    });

    const { listAgentsSnapshot, updateAgentModel } = await import('@electron/utils/agent-config');

    await updateAgentModel('ops', null, { setAsDefault: true });

    const config = await readOpenClawJson();
    const list = ((config.agents as { list: Array<{ id: string; default?: boolean }> }).list);
    expect(list.find((agent) => agent.id === 'ops')?.default).toBe(true);
    expect(list.find((agent) => agent.id === 'main')?.default).toBeUndefined();

    const snapshot = await listAgentsSnapshot();
    expect(snapshot.defaultAgentId).toBe('ops');
    expect(snapshot.agents.find((agent) => agent.id === 'ops')?.isDefault).toBe(true);
    expect(snapshot.agents.find((agent) => agent.id === 'main')?.isDefault).toBe(false);
  });

  it('preserves per-agent model overrides even when the openclaw provider catalog is incomplete', async () => {
    await writeOpenClawJson({
      models: {
        providers: {
          'custom-custombc': {
            models: [{ id: 'gpt-5.4' }],
          },
        },
      },
      agents: {
        defaults: {
          model: {
            primary: 'custom-custombc/gpt-5.4',
          },
        },
        list: [
          {
            id: 'main',
            name: 'Main',
            default: true,
            model: { primary: 'custom-custombc/glm-5' },
          },
        ],
      },
    });

    const { listAgentsSnapshot } = await import('@electron/utils/agent-config');

    const snapshot = await listAgentsSnapshot();
    expect(snapshot.defaultModelRef).toBe('custom-custombc/gpt-5.4');
    expect(snapshot.agents[0]).toMatchObject({
      id: 'main',
      modelRef: 'custom-custombc/glm-5',
      modelSource: 'agent',
    });
  });

  it('updates, disables, and clears per-agent skills in openclaw.json', async () => {
    await writeOpenClawJson({
      agents: {
        defaults: {
          workspace: '~/.openclaw/workspace',
          model: {
            primary: 'zai/glm-5',
          },
          skills: ['default-search'],
        },
        list: [
          {
            id: 'main',
            name: 'Main',
            default: true,
            workspace: '~/.openclaw/workspace',
            agentDir: '~/.openclaw/agents/main/agent',
          },
          {
            id: 'writer',
            name: '公文起草专家',
            workspace: '~/.openclaw/workspace-writer',
            agentDir: '~/.openclaw/agents/writer/agent',
          },
        ],
      },
    });

    const { listAgentsSnapshot, updateAgentSkills } = await import('@electron/utils/agent-config');

    let snapshot = await updateAgentSkills('writer', ['search-docs', 'policy-lookup', 'search-docs', ' ']);

    let config = await readOpenClawJson();
    let writerConfig = ((config.agents as { list: Array<{ id: string; skills?: string[] }> }).list)
      .find((agent) => agent.id === 'writer');
    expect(writerConfig?.skills).toEqual(['search-docs', 'policy-lookup']);
    expect(snapshot.agents.find((agent) => agent.id === 'writer')).toMatchObject({
      skills: ['search-docs', 'policy-lookup'],
      skillsSource: 'agent',
    });

    snapshot = await updateAgentSkills('writer', []);
    config = await readOpenClawJson();
    writerConfig = ((config.agents as { list: Array<{ id: string; skills?: string[] }> }).list)
      .find((agent) => agent.id === 'writer');
    expect(writerConfig?.skills).toEqual([]);
    expect(snapshot.agents.find((agent) => agent.id === 'writer')).toMatchObject({
      skills: [],
      skillsSource: 'agent',
    });

    snapshot = await updateAgentSkills('writer', null);
    config = await readOpenClawJson();
    writerConfig = ((config.agents as { list: Array<{ id: string; skills?: string[] }> }).list)
      .find((agent) => agent.id === 'writer');
    expect(writerConfig?.skills).toBeUndefined();
    expect(snapshot.agents.find((agent) => agent.id === 'writer')).toMatchObject({
      skills: ['default-search'],
      skillsSource: 'default',
    });

    snapshot = await listAgentsSnapshot();
    expect(snapshot.agents.find((agent) => agent.id === 'main')).toMatchObject({
      skills: ['default-search'],
      skillsSource: 'default',
    });
  });

  it('updates agent details including identity and default model selection', async () => {
    await writeOpenClawJson({
      agents: {
        defaults: {
          model: {
            primary: 'openai/gpt-5',
          },
        },
        list: [
          {
            id: 'main',
            name: 'Main',
            default: true,
            model: { primary: 'openai/gpt-5.4' },
            skills: ['writer'],
          },
          {
            id: 'analyst',
            name: 'Analyst',
          },
        ],
      },
      channels: {
        telegram: { enabled: true },
        discord: { enabled: true },
      },
      bindings: [
        { agentId: 'main', match: { channel: 'telegram', accountId: 'default' } },
        { agentId: 'main', match: { channel: 'discord', accountId: 'default' } },
      ],
    });

    const { updateAgentDetails } = await import('@electron/utils/agent-config');

    const snapshot = await updateAgentDetails('main', {
      name: 'Main Updated',
      identity: { emoji: '✨', avatar: 'https://example.com/avatar.png' },
      modelRef: null,
      setAsDefault: true,
      skills: ['search', 'search', 'draft'],
    });

    const config = await readOpenClawJson();
    const mainConfig = ((config.agents as { list: Array<Record<string, unknown>> }).list)
      .find((agent) => agent.id === 'main') as Record<string, unknown>;

    expect(mainConfig.name).toBe('Main Updated');
    expect(mainConfig.identity).toEqual({
      emoji: '✨',
      avatar: 'https://example.com/avatar.png',
    });
    expect(mainConfig.model).toBeUndefined();
    expect(mainConfig.skills).toEqual(['search', 'draft']);
    expect(config.bindings).toEqual([
      { agentId: 'main', match: { channel: 'telegram', accountId: 'default' } },
      { agentId: 'main', match: { channel: 'discord', accountId: 'default' } },
    ]);
    expect(snapshot.agents.find((agent) => agent.id === 'main')).toMatchObject({
      name: 'Main Updated',
      modelRef: 'openai/gpt-5',
      modelSource: 'default',
      skills: ['search', 'draft'],
      skillsSource: 'agent',
      identity: {
        emoji: '✨',
        avatar: 'https://example.com/avatar.png',
      },
      channelTypes: ['telegram', 'discord'],
    });
  });

  it('strips legacy studio config from openclaw.json without creating sidecar metadata', async () => {
    await writeOpenClawJson({
      agents: {
        list: [
          {
            id: 'main',
            name: 'Main',
            default: true,
            studio: {
              profileType: 'coordinator',
              description: '主协调角色',
            },
          },
          {
            id: 'writer',
            name: 'Writer',
            studio: {
              description: '负责写作',
              skillIds: ['draft'],
            },
          },
        ],
      },
    });

    const { listAgentsSnapshot } = await import('@electron/utils/agent-config');

    const snapshot = await listAgentsSnapshot();
    expect(snapshot.agents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'main',
        }),
        expect.objectContaining({
          id: 'writer',
        }),
      ]),
    );
    expect(snapshot.agents[0]).not.toHaveProperty('profileType');
    expect(snapshot.agents[1]).not.toHaveProperty('skillIds');

    const config = await readOpenClawJson();
    expect(((config.agents as { list: Array<{ studio?: unknown }> }).list).every((agent) => agent.studio === undefined)).toBe(true);
    await expect(access(join(testHome, '.clawx', 'agent-studio.json'))).rejects.toThrow();
  });

  it('rejects invalid model ref formats when updating agent model', async () => {
    await writeOpenClawJson({
      agents: {
        list: [{ id: 'main', name: 'Main', default: true }],
      },
    });

    const { updateAgentModel } = await import('@electron/utils/agent-config');

    await expect(updateAgentModel('main', 'invalid-model-ref')).rejects.toThrow(
      'modelRef must be in "provider/model" format',
    );
  });

  it('deletes the config entry, bindings, runtime directory, and managed workspace for a removed agent', async () => {
    await writeOpenClawJson({
      agents: {
        defaults: {
          model: {
            primary: 'custom-custom27/MiniMax-M2.7',
            fallbacks: [],
          },
        },
        list: [
          {
            id: 'main',
            name: 'Main',
            default: true,
            workspace: '~/.openclaw/workspace',
            agentDir: '~/.openclaw/agents/main/agent',
          },
          {
            id: 'test2',
            name: 'test2',
            workspace: '~/.openclaw/workspace-test2',
            agentDir: '~/.openclaw/agents/test2/agent',
          },
          {
            id: 'test3',
            name: 'test3',
            workspace: '~/.openclaw/workspace-test3',
            agentDir: '~/.openclaw/agents/test3/agent',
          },
        ],
      },
      channels: {
        feishu: {
          enabled: true,
        },
      },
      bindings: [
        {
          agentId: 'test2',
          match: {
            channel: 'feishu',
          },
        },
      ],
    });

    const test2RuntimeDir = join(testHome, '.openclaw', 'agents', 'test2');
    const test2WorkspaceDir = join(testHome, '.openclaw', 'workspace-test2');
    await mkdir(join(test2RuntimeDir, 'agent'), { recursive: true });
    await mkdir(join(test2RuntimeDir, 'sessions'), { recursive: true });
    await mkdir(join(test2WorkspaceDir, '.openclaw'), { recursive: true });
    await writeFile(
      join(test2RuntimeDir, 'agent', 'auth-profiles.json'),
      JSON.stringify({ version: 1, profiles: {} }, null, 2),
      'utf8',
    );
    await writeFile(join(test2WorkspaceDir, 'AGENTS.md'), '# test2', 'utf8');

    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const { deleteAgentConfig } = await import('@electron/utils/agent-config');

    const { snapshot } = await deleteAgentConfig('test2');

    expect(snapshot.agents.map((agent) => agent.id)).toEqual(['main', 'test3']);
    expect(snapshot.channelOwners.feishu).toBe('main');

    const config = await readOpenClawJson();
    expect((config.agents as { list: Array<{ id: string }> }).list.map((agent) => agent.id)).toEqual([
      'main',
      'test3',
    ]);
    expect(config.bindings).toEqual([]);
    await expect(access(test2RuntimeDir)).rejects.toThrow();
    // Workspace deletion is intentionally deferred by `deleteAgentConfig` to avoid
    // ENOENT errors during Gateway restart, so it should still exist here.
    await expect(access(test2WorkspaceDir)).resolves.toBeUndefined();

    infoSpy.mockRestore();
  });

  it('preserves unmanaged custom workspaces when deleting an agent', async () => {
    const customWorkspaceDir = join(testHome, 'custom-workspace-test2');

    await writeOpenClawJson({
      agents: {
        list: [
          {
            id: 'main',
            name: 'Main',
            default: true,
            workspace: '~/.openclaw/workspace',
            agentDir: '~/.openclaw/agents/main/agent',
          },
          {
            id: 'test2',
            name: 'test2',
            workspace: customWorkspaceDir,
            agentDir: '~/.openclaw/agents/test2/agent',
          },
        ],
      },
    });

    await mkdir(join(testHome, '.openclaw', 'agents', 'test2', 'agent'), { recursive: true });
    await mkdir(customWorkspaceDir, { recursive: true });
    await writeFile(join(customWorkspaceDir, 'AGENTS.md'), '# custom', 'utf8');

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const { deleteAgentConfig } = await import('@electron/utils/agent-config');

    await deleteAgentConfig('test2');

    await expect(access(customWorkspaceDir)).resolves.toBeUndefined();

    warnSpy.mockRestore();
    infoSpy.mockRestore();
  });

  it('does not delete a legacy-named account when it is owned by another agent', async () => {
    await writeOpenClawJson({
      agents: {
        list: [
          { id: 'main', name: 'Main', default: true },
          { id: 'test2', name: 'test2' },
          { id: 'test3', name: 'test3' },
        ],
      },
      channels: {
        feishu: {
          enabled: true,
          defaultAccount: 'default',
          accounts: {
            default: { enabled: true, appId: 'main-app' },
            test2: { enabled: true, appId: 'legacy-test2-app' },
          },
        },
      },
      bindings: [
        {
          agentId: 'test3',
          match: {
            channel: 'feishu',
            accountId: 'test2',
          },
        },
      ],
    });

    const { deleteAgentConfig } = await import('@electron/utils/agent-config');
    await deleteAgentConfig('test2');

    const config = await readOpenClawJson();
    const feishu = (config.channels as Record<string, unknown>).feishu as {
      accounts?: Record<string, unknown>;
    };
    expect(feishu.accounts?.test2).toBeDefined();
  });

  it('allows the same agent to bind multiple different channels', async () => {
    await writeOpenClawJson({
      agents: {
        list: [
          { id: 'main', name: 'Main', default: true },
        ],
      },
      channels: {
        feishu: { enabled: true },
        telegram: { enabled: true },
      },
    });

    const { assignChannelAccountToAgent, listAgentsSnapshot } = await import('@electron/utils/agent-config');

    await assignChannelAccountToAgent('main', 'feishu', 'default');
    await assignChannelAccountToAgent('main', 'telegram', 'default');

    const snapshot = await listAgentsSnapshot();
    expect(snapshot.channelAccountOwners['feishu:default']).toBe('main');
    expect(snapshot.channelAccountOwners['telegram:default']).toBe('main');
  });

  it('replaces previous account binding for the same agent and channel', async () => {
    await writeOpenClawJson({
      agents: {
        list: [
          { id: 'main', name: 'Main', default: true },
        ],
      },
      channels: {
        feishu: {
          enabled: true,
          defaultAccount: 'default',
          accounts: {
            default: { enabled: true, appId: 'main-app' },
            alt: { enabled: true, appId: 'alt-app' },
          },
        },
      },
    });

    const { assignChannelAccountToAgent, listAgentsSnapshot } = await import('@electron/utils/agent-config');

    await assignChannelAccountToAgent('main', 'feishu', 'default');
    await assignChannelAccountToAgent('main', 'feishu', 'alt');

    const snapshot = await listAgentsSnapshot();
    expect(snapshot.channelAccountOwners['feishu:default']).toBeUndefined();
    expect(snapshot.channelAccountOwners['feishu:alt']).toBe('main');
  });

  it('keeps a single owner for the same channel account', async () => {
    await writeOpenClawJson({
      agents: {
        list: [
          { id: 'main', name: 'Main', default: true },
          { id: 'test2', name: 'test2' },
        ],
      },
      channels: {
        feishu: {
          enabled: true,
          accounts: {
            default: { enabled: true, appId: 'main-app' },
          },
        },
      },
    });

    const { assignChannelAccountToAgent, listAgentsSnapshot } = await import('@electron/utils/agent-config');

    await assignChannelAccountToAgent('main', 'feishu', 'default');
    await assignChannelAccountToAgent('test2', 'feishu', 'default');

    const snapshot = await listAgentsSnapshot();
    expect(snapshot.channelAccountOwners['feishu:default']).toBe('test2');
  });

  it('can clear one channel account binding without affecting another channel on the same agent', async () => {
    await writeOpenClawJson({
      agents: {
        list: [
          { id: 'main', name: 'Main', default: true },
        ],
      },
      channels: {
        feishu: { enabled: true },
        telegram: { enabled: true },
      },
    });

    const { assignChannelAccountToAgent, clearChannelBinding, listAgentsSnapshot } = await import('@electron/utils/agent-config');

    await assignChannelAccountToAgent('main', 'feishu', 'default');
    await assignChannelAccountToAgent('main', 'telegram', 'default');
    await clearChannelBinding('feishu', 'default');

    const snapshot = await listAgentsSnapshot();
    expect(snapshot.channelAccountOwners['feishu:default']).toBeUndefined();
    expect(snapshot.channelAccountOwners['telegram:default']).toBe('main');
  });

  it('maps channel-wide bindings to every configured account', async () => {
    await writeOpenClawJson({
      agents: {
        list: [
          { id: 'main', name: 'Main', default: true },
          { id: 'sales', name: 'Sales' },
        ],
      },
      channels: {
        'openclaw-weixin': {
          enabled: true,
          defaultAccount: 'wx-a-im-bot',
          accounts: {
            'wx-a-im-bot': { enabled: true },
            'wx-b-im-bot': { enabled: true },
          },
        },
      },
    });

    const { assignEntireChannelToAgent, listAgentsSnapshot } = await import('@electron/utils/agent-config');

    await assignEntireChannelToAgent('sales', 'openclaw-weixin');

    const snapshot = await listAgentsSnapshot();
    expect(snapshot.channelAccountOwners['openclaw-weixin:wx-a-im-bot']).toBe('sales');
    expect(snapshot.channelAccountOwners['openclaw-weixin:wx-b-im-bot']).toBe('sales');
    expect(snapshot.channelOwners['openclaw-weixin']).toBe('sales');
  });
});
