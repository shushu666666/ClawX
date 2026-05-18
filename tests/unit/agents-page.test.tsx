import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Agents } from '../../src/pages/Agents/index';

const navigateMock = vi.fn();
const hostApiFetchMock = vi.fn();
const fetchAgentsMock = vi.fn();
const updateAgentMock = vi.fn();
const updateAgentModelMock = vi.fn();
const updateAgentSkillsMock = vi.fn();
const updateAgentDetailsMock = vi.fn();
const deleteAgentMock = vi.fn();
const refreshProviderSnapshotMock = vi.fn();
const fetchSkillsMock = vi.fn();
const gatewayRpcMock = vi.fn();

const { gatewayState, agentsState, providersState, skillsState } = vi.hoisted(() => ({
  gatewayState: {
    status: { state: 'running', port: 18789 },
  },
  agentsState: {
    agents: [] as Array<Record<string, unknown>>,
    defaultModelRef: null as string | null,
    loading: false,
    error: null as string | null,
    configuredChannelTypes: [] as string[],
  },
  providersState: {
    accounts: [] as Array<Record<string, unknown>>,
    statuses: [] as Array<Record<string, unknown>>,
    vendors: [] as Array<Record<string, unknown>>,
    defaultAccountId: '' as string,
  },
  skillsState: {
    skills: [] as Array<Record<string, unknown>>,
  },
}));

vi.mock('@/stores/gateway', () => ({
  useGatewayStore: (selector: (state: typeof gatewayState & { rpc: typeof gatewayRpcMock }) => unknown) => selector({
    ...gatewayState,
    rpc: gatewayRpcMock,
  }),
}));

vi.mock('@/stores/skills', () => ({
  useSkillsStore: (selector?: (state: {
    skills: Array<Record<string, unknown>>;
    fetchSkills: typeof fetchSkillsMock;
  }) => unknown) => {
    const state = {
      ...skillsState,
      fetchSkills: fetchSkillsMock,
    };
    return typeof selector === 'function' ? selector(state) : state;
  },
}));

vi.mock('@/stores/agents', () => ({
  useAgentsStore: (selector?: (state: typeof agentsState & {
    fetchAgents: typeof fetchAgentsMock;
    updateAgent: typeof updateAgentMock;
    updateAgentModel: typeof updateAgentModelMock;
    updateAgentSkills: typeof updateAgentSkillsMock;
    updateAgentDetails: typeof updateAgentDetailsMock;
    createAgent: ReturnType<typeof vi.fn>;
    deleteAgent: typeof deleteAgentMock;
  }) => unknown) => {
    const state = {
      ...agentsState,
      fetchAgents: fetchAgentsMock,
      updateAgent: updateAgentMock,
      updateAgentModel: updateAgentModelMock,
      updateAgentSkills: updateAgentSkillsMock,
      updateAgentDetails: updateAgentDetailsMock,
      createAgent: vi.fn(),
      deleteAgent: deleteAgentMock,
    };
    return typeof selector === 'function' ? selector(state) : state;
  },
}));

vi.mock('@/stores/providers', () => ({
  useProviderStore: (selector: (state: typeof providersState & {
    refreshProviderSnapshot: typeof refreshProviderSnapshotMock;
  }) => unknown) => {
    const state = {
      ...providersState,
      refreshProviderSnapshot: refreshProviderSnapshotMock,
    };
    return selector(state);
  },
}));

vi.mock('@/lib/host-api', () => ({
  hostApiFetch: (...args: unknown[]) => hostApiFetchMock(...args),
}));

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>();
  return {
    ...actual,
    initReactI18next: actual.initReactI18next ?? { type: '3rdParty', init: () => {} },
    useTranslation: () => ({
      t: (key: string) => key,
      i18n: { language: 'zh-CN' },
    }),
  };
});

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

function selectDialogTab(dialog: HTMLElement, name: string) {
  const tab = within(dialog).getByRole('tab', { name });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

describe('Agents page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    gatewayState.status = { state: 'running', port: 18789 };
    agentsState.agents = [];
    agentsState.defaultModelRef = null;
    skillsState.skills = [];
    providersState.accounts = [];
    providersState.statuses = [];
    providersState.vendors = [];
    providersState.defaultAccountId = '';
    fetchAgentsMock.mockResolvedValue(undefined);
    updateAgentMock.mockResolvedValue(undefined);
    updateAgentModelMock.mockResolvedValue(undefined);
    updateAgentSkillsMock.mockResolvedValue(undefined);
    updateAgentDetailsMock.mockResolvedValue(undefined);
    deleteAgentMock.mockResolvedValue(undefined);
    refreshProviderSnapshotMock.mockResolvedValue(undefined);
    fetchSkillsMock.mockResolvedValue(undefined);
    gatewayRpcMock.mockResolvedValue({ sessions: [] });
    navigateMock.mockReset();
    hostApiFetchMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/api/skills?agentId=')) {
        return skillsState.skills;
      }
      if (path.startsWith('/api/agents/') && path.includes('/prompt-files/')) {
        return { content: 'prompt file content' };
      }
      if (path === '/api/sessions/list') {
        return {
          success: true,
          sessions: [
            {
              key: 'agent:main:desk',
              label: 'Desk session',
              preview: 'Last reply preview',
              updatedAt: '2026-05-15T10:00:00.000Z',
              model: 'openai/gpt-5',
            },
            {
              key: 'agent:other:desk',
              label: 'Other session',
            },
          ],
        };
      }
      if (path === '/api/agents') {
        return {
          agents: agentsState.agents,
          defaultAgentId: agentsState.agents.find((agent) => agent.isDefault)?.id || 'main',
          defaultModelRef: agentsState.defaultModelRef,
          configuredChannelTypes: agentsState.configuredChannelTypes,
          channelOwners: {},
          channelAccountOwners: {},
        };
      }
      throw new Error(`Unexpected host API call: ${path}`);
    });
  });

  it('shows default model as a selectable model option in the detail dialog', async () => {
    agentsState.agents = [
      {
        id: 'main',
        name: 'Main',
        isDefault: true,
        modelRef: 'openrouter/anthropic/claude-opus-4.6',
        modelSource: 'default',
        workspace: '~/.openclaw/workspace',
        mainSessionKey: 'agent:main:desk',
        channelTypes: [],
        skills: null,
        skillsSource: 'none',
      },
    ];
    agentsState.defaultModelRef = 'openrouter/anthropic/claude-opus-4.6';
    providersState.accounts = [
      {
        id: 'openrouter-default',
        label: 'OpenRouter',
        vendorId: 'openrouter',
        authMode: 'api_key',
        model: 'openrouter/anthropic/claude-opus-4.6',
        enabled: true,
        createdAt: '2026-03-24T00:00:00.000Z',
        updatedAt: '2026-03-24T00:00:00.000Z',
      },
    ];
    providersState.statuses = [{ id: 'openrouter-default', hasKey: true }];
    providersState.vendors = [
      { id: 'openrouter', name: 'OpenRouter', modelIdPlaceholder: 'anthropic/claude-opus-4.6' },
    ];
    providersState.defaultAccountId = 'openrouter-default';

    render(<Agents />);

    await waitFor(() => {
      expect(fetchAgentsMock).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByTitle('settings'));

    const dialog = await screen.findByTestId('agent-detail-dialog');
    expect(within(dialog).getByRole('tab', { name: 'settingsDialog.tabs.overview' })).toBeInTheDocument();
    expect(within(dialog).getByRole('tab', { name: 'settingsDialog.tabs.skills' })).toBeInTheDocument();
    expect(within(dialog).getByRole('tab', { name: 'settingsDialog.tabs.workflow' })).toBeInTheDocument();
    expect(within(dialog).getByRole('tab', { name: 'settingsDialog.tabs.runtime' })).toBeInTheDocument();
    expect(within(dialog).getByRole('tab', { name: 'settingsDialog.tabs.channels' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('tab', { name: 'settingsDialog.tabs.settings' })).not.toBeInTheDocument();
    expect(within(dialog).getByText('settingsDialog.agentIdLabel')).toBeInTheDocument();
    expect(within(dialog).getAllByText('settingsDialog.overview.skills').length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText('settingsDialog.overview.channels').length).toBeGreaterThan(0);
    expect(within(dialog).getByTestId('agent-model-select')).toHaveTextContent('settingsDialog.defaultModelOption');
    fireEvent.click(within(dialog).getByTestId('agent-detail-save-button'));

    await waitFor(() => {
      expect(screen.queryByTestId('agent-detail-dialog')).not.toBeInTheDocument();
    });
    expect(updateAgentDetailsMock).not.toHaveBeenCalled();
  });

  it('allows deleting a non-default role from its card actions', async () => {
    agentsState.agents = [
      {
        id: 'writer',
        name: 'Writer',
        isDefault: false,
        modelRef: 'openai/gpt-5',
        modelSource: 'agent',
        workspace: '~/.openclaw/workspace-writer',
        mainSessionKey: 'agent:writer:main',
        channelTypes: [],
        skills: null,
        skillsSource: 'none',
      },
    ];

    render(<Agents />);

    await waitFor(() => {
      expect(fetchAgentsMock).toHaveBeenCalledTimes(1);
    });

    const card = screen.getByTestId('agent-overview-card');
    fireEvent.mouseEnter(card);

    const deleteButton = screen.getByTitle('deleteAgent');
    fireEvent.click(deleteButton);

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('button')[1]);

    await waitFor(() => {
      expect(deleteAgentMock).toHaveBeenCalledWith('writer', { skipImpactConfirm: true });
    });
  });

  it('lets assigned globally disabled skills be removed from the detail dialog', async () => {
    agentsState.agents = [
      {
        id: 'main',
        name: 'Main',
        isDefault: true,
        modelRef: 'openai/gpt-5',
        modelSource: 'agent',
        workspace: '~/.openclaw/workspace',
        mainSessionKey: 'agent:main:main',
        channelTypes: [],
        skills: ['disabled-assigned'],
        skillsSource: 'agent',
      },
    ];
    skillsState.skills = [
      {
        id: 'disabled-unassigned',
        name: 'Disabled Unassigned',
        description: 'Unavailable globally',
        enabled: false,
        ready: true,
        version: '1.0.0',
      },
      {
        id: 'disabled-assigned',
        name: 'Disabled Assigned',
        description: 'Historical assignment',
        enabled: false,
        ready: true,
        version: '1.0.0',
      },
      {
        id: 'enabled-skill',
        name: 'Enabled Skill',
        description: 'Available globally',
        enabled: true,
        ready: true,
        version: '1.0.0',
      },
    ];

    render(<Agents />);

    await waitFor(() => {
      expect(fetchAgentsMock).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByTitle('settings'));
    const settingsDialog = await screen.findByTestId('agent-detail-dialog');
    selectDialogTab(settingsDialog, 'settingsDialog.tabs.skills');
    expect(within(settingsDialog).queryByLabelText('settingsDialog.profileTypeLabel')).not.toBeInTheDocument();
    expect(screen.queryByText('Disabled Unassigned')).not.toBeInTheDocument();
    expect(screen.getByText('Disabled Assigned')).toBeInTheDocument();
    expect(screen.getByText('settingsDialog.skillAssigned')).toBeInTheDocument();
    expect(screen.getByText('settingsDialog.skillDisabled')).toBeInTheDocument();

    const disabledAssignedItem = within(settingsDialog).getByTestId('agent-skill-list-item-disabled-assigned');
    fireEvent.click(within(disabledAssignedItem).getByRole('switch'));
    fireEvent.click(within(settingsDialog).getByTestId('agent-detail-save-button'));

    await waitFor(() => {
      expect(updateAgentDetailsMock).toHaveBeenCalledWith('main', expect.objectContaining({
        skills: [],
      }));
    });
  });

  it('saves custom skill assignments with OpenClaw runtime skill names', async () => {
    agentsState.agents = [
      {
        id: 'main',
        name: 'Main',
        isDefault: true,
        modelRef: 'openai/gpt-5',
        modelSource: 'agent',
        workspace: '~/.openclaw/workspace',
        mainSessionKey: 'agent:main:main',
        channelTypes: [],
        skills: ['desearch-web-search'],
        skillsSource: 'agent',
      },
    ];
    skillsState.skills = [
      {
        id: 'desearch-web-search',
        name: 'web-search',
        description: 'Search the web',
        enabled: true,
        ready: true,
        version: '1.0.0',
      },
    ];

    render(<Agents />);

    await waitFor(() => {
      expect(fetchAgentsMock).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByTitle('settings'));
    const settingsDialog = await screen.findByTestId('agent-detail-dialog');
    selectDialogTab(settingsDialog, 'settingsDialog.tabs.skills');
    expect(within(settingsDialog).getByText('web-search')).toBeInTheDocument();

    fireEvent.click(within(settingsDialog).getByTestId('agent-detail-save-button'));

    await waitFor(() => {
      expect(updateAgentDetailsMock).toHaveBeenCalledWith('main', expect.objectContaining({
        skills: ['web-search'],
      }));
    });
  });

  it('hides unavailable skills in the old skill list and shows old channel/runtime tabs', async () => {
    agentsState.agents = [
      {
        id: 'main',
        name: 'Main',
        isDefault: true,
        modelRef: 'openai/gpt-5',
        modelSource: 'agent',
        workspace: '~/.openclaw/workspace',
        mainSessionKey: 'agent:main:main',
        channelTypes: ['telegram'],
        skills: [],
        skillsSource: 'agent',
      },
    ];
    skillsState.skills = [
      {
        id: 'enabled-skill',
        name: 'Enabled Skill',
        description: 'Available globally',
        enabled: true,
        ready: true,
        version: '1.0.0',
      },
      {
        id: 'disabled-unassigned',
        name: 'Disabled Unassigned',
        description: 'Unavailable globally',
        enabled: false,
        ready: true,
        version: '1.0.0',
      },
    ];

    render(<Agents />);

    await waitFor(() => {
      expect(fetchAgentsMock).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByTitle('settings'));
    const settingsDialog = await screen.findByTestId('agent-detail-dialog');
    selectDialogTab(settingsDialog, 'settingsDialog.tabs.skills');

    expect(within(settingsDialog).getByText('Enabled Skill')).toBeInTheDocument();
    expect(screen.queryByText('Disabled Unassigned')).not.toBeInTheDocument();

    selectDialogTab(settingsDialog, 'settingsDialog.tabs.channels');
    expect(within(settingsDialog).getByText('Telegram')).toBeInTheDocument();
    expect(within(settingsDialog).getByText('telegram')).toBeInTheDocument();
    selectDialogTab(settingsDialog, 'settingsDialog.tabs.runtime');
    expect(within(settingsDialog).getByText('settingsDialog.runtimeTitle')).toBeInTheDocument();
    expect(within(settingsDialog).getByText('Desk session')).toBeInTheDocument();
    expect(within(settingsDialog).getByText('Last reply preview')).toBeInTheDocument();
    expect(within(settingsDialog).queryByText('Other session')).not.toBeInTheDocument();
  });

  it('confirms before overwriting externally changed edited fields', async () => {
    agentsState.agents = [
      {
        id: 'main',
        name: 'Main',
        isDefault: true,
        modelRef: 'openai/gpt-5',
        modelSource: 'agent',
        workspace: '~/.openclaw/workspace',
        mainSessionKey: 'agent:main:main',
        channelTypes: [],
        skills: null,
        skillsSource: 'none',
      },
    ];

    render(<Agents />);

    await waitFor(() => {
      expect(fetchAgentsMock).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByTitle('settings'));
    const settingsDialog = await screen.findByTestId('agent-detail-dialog');
    fireEvent.change(within(settingsDialog).getByTestId('agent-name-input'), {
      target: { value: 'Local edit' },
    });

    agentsState.agents = [
      {
        ...agentsState.agents[0],
        name: 'External edit',
      },
    ];

    fireEvent.click(within(settingsDialog).getByTestId('agent-detail-save-button'));

    expect(await screen.findByText('settingsDialog.conflictTitle')).toBeInTheDocument();
    expect(updateAgentDetailsMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('settingsDialog.conflictOverwrite'));

    await waitFor(() => {
      expect(updateAgentDetailsMock).toHaveBeenCalledWith('main', expect.objectContaining({
        name: 'Local edit',
      }));
    });
  });

  it('keeps the last agent snapshot visible while a refresh is in flight', async () => {
    agentsState.agents = [
      {
        id: 'main',
        name: 'Main',
        isDefault: true,
        modelRef: 'openai/gpt-5',
        modelSource: 'agent',
        workspace: '~/.openclaw/workspace',
        mainSessionKey: 'agent:main:main',
        channelTypes: [],
        skills: null,
        skillsSource: 'none',
      },
    ];

    const { rerender } = render(<Agents />);

    expect(await screen.findByText('Main')).toBeInTheDocument();

    agentsState.loading = true;
    await act(async () => {
      rerender(<Agents />);
    });

    expect(screen.getByText('Main')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps the blocking spinner during the initial load before any stable snapshot exists', async () => {
    agentsState.loading = true;
    fetchAgentsMock.mockImplementation(() => new Promise(() => {}));
    refreshProviderSnapshotMock.mockImplementation(() => new Promise(() => {}));

    const { container } = render(<Agents />);

    expect(container.querySelector('svg.animate-spin')).toBeTruthy();
    expect(screen.queryByText('title')).not.toBeInTheDocument();
  });
});
