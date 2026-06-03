import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Sidebar } from '@/components/layout/Sidebar';

const toastSuccessMock = vi.fn();
const toastErrorMock = vi.fn();

vi.mock('sonner', () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccessMock(...args),
    error: (...args: unknown[]) => toastErrorMock(...args),
  },
}));

const { settingsState, chatState, gatewayState, agentsState, updateState } = vi.hoisted(() => ({
  settingsState: {
    sidebarCollapsed: false,
    sidebarWidth: 240,
    language: 'en',
    brandingOverrides: null,
    setSidebarCollapsed: vi.fn(),
    setSidebarWidth: vi.fn(),
  },
  chatState: {
    sessions: [
      {
        key: 'agent:main:sidebar-layout-a',
        label: 'Aligned title A',
        pinned: false,
      },
      {
        key: 'agent:research:sidebar-layout-b',
        label: 'Aligned title B',
        pinned: false,
      },
    ],
    currentSessionKey: 'agent:main:sidebar-layout-a',
    sending: false,
    pendingFinal: false,
    sendStage: null as string | null,
    streamingMessage: null as unknown,
    streamingTools: [] as Array<Record<string, unknown>>,
    sessionRunningState: {} as Record<string, boolean>,
    sessionLabels: {},
    sessionLastActivity: {
      'agent:main:sidebar-layout-a': 2,
      'agent:research:sidebar-layout-b': 1,
    } as Record<string, number>,
    messages: [] as Array<Record<string, unknown>>,
    composerDrafts: {} as Record<string, { text: string; attachments: unknown[]; targetAgentId: string | null }>,
    switchSession: vi.fn(),
    newSession: vi.fn(),
    archiveSession: vi.fn(),
    deleteSession: vi.fn(),
    renameSession: vi.fn(),
    toggleSessionPin: vi.fn(),
    loadSessions: vi.fn(),
    loadHistory: vi.fn(),
  },
  gatewayState: {
    status: { state: 'stopped' },
  },
  agentsState: {
    agents: [
      { id: 'main', name: 'Main Role' },
      { id: 'research', name: 'Operations Specialist Team' },
    ],
    fetchAgents: vi.fn(),
  },
  updateState: {
    currentVersion: '2026.4.9',
  },
}));

vi.mock('@/stores/settings', () => ({
  useSettingsStore: Object.assign(
    (selector: (state: typeof settingsState) => unknown) => selector(settingsState),
    {
      getState: () => settingsState,
    },
  ),
}));

vi.mock('@/stores/chat', () => ({
  useChatStore: Object.assign(
    (selector: (state: typeof chatState) => unknown) => selector(chatState),
    {
      getState: () => chatState,
    },
  ),
}));

vi.mock('@/stores/gateway', () => ({
  useGatewayStore: (selector: (state: typeof gatewayState) => unknown) => selector(gatewayState),
}));

vi.mock('@/stores/agents', () => ({
  useAgentsStore: Object.assign(
    (selector: (state: typeof agentsState) => unknown) => selector(agentsState),
    {
      getState: () => agentsState,
    },
  ),
}));

vi.mock('@/stores/update', () => ({
  useUpdateStore: (selector: (state: typeof updateState) => unknown) => selector(updateState),
}));

vi.mock('@/lib/host-api', () => ({
  hostApiFetch: vi.fn(),
}));

vi.mock('@/components/ui/confirm-dialog', () => ({
  ConfirmDialog: () => null,
}));

vi.mock('@/components/branding/AppLogo', () => ({
  AppLogo: ({ testId, className }: { testId?: string; className?: string }) => (
    <div data-testid={testId} className={className} />
  ),
}));

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>();
  return {
    ...actual,
    initReactI18next: actual.initReactI18next ?? { type: '3rdParty', init: () => {} },
    useTranslation: () => ({
      t: (key: string) => key,
      i18n: { resolvedLanguage: 'en' },
    }),
  };
});

describe('Sidebar session layout', () => {
  beforeEach(() => {
    chatState.sessions = [
      {
        key: 'agent:main:sidebar-layout-a',
        label: 'Aligned title A',
        pinned: false,
      },
      {
        key: 'agent:research:sidebar-layout-b',
        label: 'Aligned title B',
        pinned: false,
      },
    ];
    chatState.currentSessionKey = 'agent:main:sidebar-layout-a';
    chatState.sending = false;
    chatState.pendingFinal = false;
    chatState.sendStage = null;
    chatState.streamingMessage = null;
    chatState.streamingTools = [];
    chatState.sessionRunningState = {};
    chatState.sessionLabels = {};
    chatState.sessionLastActivity = {
      'agent:main:sidebar-layout-a': 2,
      'agent:research:sidebar-layout-b': 1,
    };
    chatState.messages = [];
    chatState.composerDrafts = {};
    chatState.sessionLabels = {};
    gatewayState.status = { state: 'stopped' };
    updateState.currentVersion = '2026.4.9';
    toastSuccessMock.mockReset();
    toastErrorMock.mockReset();
  });

  it('copies the session id from the session menu above delete', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId('sidebar-session-menu-trigger-agent:main:sidebar-layout-a'));
    const copyButton = await screen.findByTestId('sidebar-session-menu-copy-id-agent:main:sidebar-layout-a');
    const deleteButton = screen.getByTestId('sidebar-session-menu-delete-agent:main:sidebar-layout-a');

    expect(copyButton.compareDocumentPosition(deleteButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('agent:main:sidebar-layout-a');
    });
    expect(toastSuccessMock).toHaveBeenCalledWith('common:sidebar.copySessionIdSuccess');
    expect(screen.queryByTestId('sidebar-session-menu-panel-agent:main:sidebar-layout-a')).not.toBeInTheDocument();
  });

  it('renders fixed-width role badges and relaxed idle title columns for session rows', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    const shortRole = screen.getByTestId('sidebar-session-role-agent:main:sidebar-layout-a');
    const longRole = screen.getByTestId('sidebar-session-role-agent:research:sidebar-layout-b');
    const shortTitle = screen.getByTestId('sidebar-session-title-agent:main:sidebar-layout-a');
    const longTitle = screen.getByTestId('sidebar-session-title-agent:research:sidebar-layout-b');
    const shortButton = screen.getByTestId('sidebar-session-button-agent:main:sidebar-layout-a');
    const longButton = screen.getByTestId('sidebar-session-button-agent:research:sidebar-layout-b');

    expect(shortRole).toHaveClass('w-[63px]', 'inline-flex', 'shrink-0');
    expect(longRole).toHaveClass('w-[63px]', 'inline-flex', 'shrink-0');
    expect(shortRole).toHaveAttribute('title', 'Main Role');
    expect(longRole).toHaveAttribute('title', 'Operations Specialist Team');

    expect(shortTitle).toHaveClass('min-w-0', 'flex-1', 'truncate');
    expect(longTitle).toHaveClass('min-w-0', 'flex-1', 'truncate');
    expect(shortButton).toHaveClass('pr-3', 'group-hover:pr-10');
    expect(longButton).toHaveClass('pr-3', 'group-hover:pr-10');
    expect(shortButton).toHaveClass('transition-colors');
    expect(longButton).toHaveClass('transition-colors');
    expect(shortButton).not.toHaveClass('transition-all');
    expect(longButton).not.toHaveClass('transition-all');
    expect(shortButton).not.toHaveClass('pr-12');
    expect(longButton).not.toHaveClass('pr-12');
  });

  it('reserves action space only when a persistent status indicator is visible', () => {
    chatState.sessions = [
      {
        key: 'agent:main:sidebar-layout-a',
        label: 'Aligned title A',
        pinned: false,
      },
      {
        key: 'agent:research:sidebar-layout-b',
        label: 'Aligned title B',
        pinned: true,
      },
    ];

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    const idleButton = screen.getByTestId('sidebar-session-button-agent:main:sidebar-layout-a');
    const pinnedButton = screen.getByTestId('sidebar-session-button-agent:research:sidebar-layout-b');
    const idleMenuTrigger = screen.getByTestId('sidebar-session-menu-trigger-agent:main:sidebar-layout-a');
    const pinnedMenuTrigger = screen.getByTestId('sidebar-session-menu-trigger-agent:research:sidebar-layout-b');

    expect(idleButton).toHaveClass('pr-3', 'group-hover:pr-10');
    expect(pinnedButton).toHaveClass('pr-10');
    expect(pinnedButton).not.toHaveClass('group-hover:pr-10');
    expect(idleMenuTrigger).toHaveClass('pointer-events-none', 'group-hover:pointer-events-auto');
    expect(pinnedMenuTrigger).toHaveClass('pointer-events-none', 'group-hover:pointer-events-auto');
  });

  it('shows spinning run indicators for every running session while keeping actions hover-revealed', () => {
    chatState.sessionRunningState = {
      'agent:main:sidebar-layout-a': true,
      'agent:research:sidebar-layout-b': true,
    };

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    const primaryRunningIndicator = screen.getByTestId('sidebar-session-running-indicator-agent:main:sidebar-layout-a');
    const secondaryRunningIndicator = screen.getByTestId('sidebar-session-running-indicator-agent:research:sidebar-layout-b');
    const activeMenuTrigger = screen.getByTestId('sidebar-session-menu-trigger-agent:main:sidebar-layout-a');
    const backgroundMenuTrigger = screen.getByTestId('sidebar-session-menu-trigger-agent:research:sidebar-layout-b');
    const activeButton = screen.getByTestId('sidebar-session-button-agent:main:sidebar-layout-a');
    const backgroundButton = screen.getByTestId('sidebar-session-button-agent:research:sidebar-layout-b');

    expect(primaryRunningIndicator).toHaveClass('opacity-100', 'group-hover:opacity-0');
    expect(secondaryRunningIndicator).toHaveClass('opacity-100', 'group-hover:opacity-0');
    expect(activeMenuTrigger).toHaveClass('pointer-events-none', 'opacity-0', 'group-hover:pointer-events-auto', 'group-hover:opacity-100');
    expect(backgroundMenuTrigger).toHaveClass('pointer-events-none', 'opacity-0', 'group-hover:pointer-events-auto', 'group-hover:opacity-100');
    expect(activeButton).toHaveClass('pr-10');
    expect(backgroundButton).toHaveClass('pr-10');
  });

  it('orders sessions by updatedAt, ignoring sessionLastActivity', () => {
    chatState.sessions = [
      {
        key: 'agent:main:sidebar-layout-a',
        label: 'Higher updatedAt',
        pinned: false,
        // createdAt is older, but updatedAt is in minute 2 — should sort first
        createdAt: 1_000,
        updatedAt: 120_001,
      },
      {
        key: 'agent:research:sidebar-layout-b',
        label: 'Lower updatedAt',
        pinned: false,
        // createdAt is newer, but updatedAt is in minute 1 — should sort second
        createdAt: 200_000,
        updatedAt: 60_001,
      },
    ];
    // sessionLastActivity is opposite to updatedAt order — must have no effect
    chatState.sessionLastActivity = {
      'agent:main:sidebar-layout-a': 1,
      'agent:research:sidebar-layout-b': 9_000,
    };

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    const sessionButtons = screen.getAllByTestId(/^sidebar-session-button-/);
    expect(sessionButtons.map((button) => button.getAttribute('data-testid'))).toEqual([
      'sidebar-session-button-agent:main:sidebar-layout-a',
      'sidebar-session-button-agent:research:sidebar-layout-b',
    ]);
  });

  it('sorts by millisecond updatedAt within the same minute', () => {
    chatState.sessions = [
      {
        key: 'agent:research:sidebar-layout-b',
        label: 'Later within minute',
        pinned: false,
        updatedAt: 60_500,
      },
      {
        key: 'agent:main:sidebar-layout-a',
        label: 'Earlier within minute',
        pinned: false,
        updatedAt: 60_001,
      },
    ];
    chatState.sessionLastActivity = {};

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    // Both are in minute 1, but ms-level updatedAt still orders them
    const sessionButtons = screen.getAllByTestId(/^sidebar-session-button-/);
    expect(sessionButtons.map((button) => button.getAttribute('data-testid'))).toEqual([
      'sidebar-session-button-agent:research:sidebar-layout-b',
      'sidebar-session-button-agent:main:sidebar-layout-a',
    ]);
  });

  it('sorts by updatedAt even when createdAt is absent', () => {
    chatState.sessions = [
      {
        key: 'agent:main:sidebar-layout-a',
        label: 'Older',
        pinned: false,
        updatedAt: 60_001,
      },
      {
        key: 'agent:research:sidebar-layout-b',
        label: 'Newer',
        pinned: false,
        updatedAt: 180_001,
      },
    ];
    // sessionLastActivity is opposite — must have no effect
    chatState.sessionLastActivity = {
      'agent:main:sidebar-layout-a': 9_000,
      'agent:research:sidebar-layout-b': 1,
    };

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    const sessionButtons = screen.getAllByTestId(/^sidebar-session-button-/);
    expect(sessionButtons.map((button) => button.getAttribute('data-testid'))).toEqual([
      'sidebar-session-button-agent:research:sidebar-layout-b',
      'sidebar-session-button-agent:main:sidebar-layout-a',
    ]);
  });

  it('keeps pinned sessions ordered by pinOrder then updatedAt', () => {
    chatState.sessions = [
      {
        key: 'agent:main:pinned-old',
        label: 'Pinned older',
        pinned: true,
        pinOrder: 1,
        updatedAt: 60_001,
      },
      {
        key: 'agent:research:pinned-new',
        label: 'Pinned newer',
        pinned: true,
        pinOrder: 1,
        updatedAt: 180_001,
      },
      {
        key: 'agent:main:pinned-second',
        label: 'Pinned second',
        pinned: true,
        pinOrder: 2,
        updatedAt: 300_001,
      },
    ];
    chatState.sessionLastActivity = {
      'agent:main:pinned-old': 9_000,
      'agent:research:pinned-new': 1,
      'agent:main:pinned-second': 10_000,
    };

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    const pinnedButtons = Array.from(
      screen.getByTestId('sidebar-pinned-sessions').querySelectorAll('[data-testid^="sidebar-session-button-"]'),
    );
    expect(pinnedButtons.map((button) => button.getAttribute('data-testid'))).toEqual([
      'sidebar-session-button-agent:research:pinned-new',
      'sidebar-session-button-agent:main:pinned-old',
      'sidebar-session-button-agent:main:pinned-second',
    ]);
  });

  it('renders regular and cron sessions directly without collapsible sections', () => {
    chatState.sessions = [
      {
        key: 'agent:main:main',
        label: 'Main conversation',
        pinned: false,
        updatedAt: 2_000,
      },
      {
        key: 'agent:main:cron:daily-report',
        label: 'Cron: Daily report',
        pinned: false,
        updatedAt: 1_000,
      },
    ];
    chatState.sessionLastActivity = {};

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('sidebar-session-list-title')).toHaveTextContent('Recent Sessions');
    expect(screen.queryByTestId('sidebar-session-section-history')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-session-section-cron')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-session-section-dream')).not.toBeInTheDocument();
    expect(screen.getByTestId('sidebar-session-agent:main:main')).toBeVisible();
    expect(screen.getByTestId('sidebar-session-agent:main:cron:daily-report')).toBeVisible();

    const sessionButtons = screen.getAllByTestId(/^sidebar-session-button-/);
    expect(sessionButtons.map((button) => button.getAttribute('data-testid'))).toEqual([
      'sidebar-session-button-agent:main:main',
      'sidebar-session-button-agent:main:cron:daily-report',
    ]);
  });

  it('groups dream sessions into the dream section and keeps them there after rename', () => {
    chatState.sessions = [
      {
        key: 'agent:main:main',
        label: 'Main conversation',
        pinned: false,
        updatedAt: 4_000,
      },
      {
        key: 'agent:main:cron:daily-report',
        label: 'Cron: Daily report',
        pinned: false,
        updatedAt: 2_000,
      },
      {
        key: 'agent:main:dream:main',
        label: 'Night memory digest',
        pinned: false,
        updatedAt: 3_000,
      },
    ];
    chatState.sessionLastActivity = {};

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    const dreamSection = screen.getByTestId('sidebar-session-section-dream');

    expect(dreamSection).toHaveTextContent('Dream');
    expect(screen.getByTestId('sidebar-session-section-toggle-dream')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('sidebar-session-agent:main:dream:main')).not.toBeInTheDocument();

    const sessionList = screen.getByTestId('sidebar-session-list');
    expect(sessionList.lastElementChild).toBe(dreamSection);

    fireEvent.click(screen.getByTestId('sidebar-session-section-toggle-dream'));

    expect(screen.getByTestId('sidebar-session-agent:main:dream:main')).toBeVisible();
    expect(screen.getByTestId('sidebar-session-title-agent:main:dream:main')).toHaveTextContent('Night memory digest');
  });

  it('groups dream diary aliases by label when duplicate session keys share one transcript', () => {
    chatState.sessions = [
      {
        key: 'agent:main:main',
        label: 'Main conversation',
        pinned: false,
        updatedAt: 4_000,
      },
      {
        key: 'agent:main:session-1779995035979',
        label: 'Deep AI Worker',
        pinned: false,
        updatedAt: 3_000,
      },
    ];
    chatState.sessionLabels = {
      'agent:main:session-1779995035979': 'Write a dream diary entry from',
    };
    chatState.sessionLastActivity = {};

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('sidebar-session-section-dream')).toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-session-agent:main:session-1779995035979')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-session-button-agent:main:session-1779995035979')).not.toBeInTheDocument();
  });

  it('keeps pinned sessions out of the grouped unpinned sections', () => {
    chatState.sessions = [
      {
        key: 'agent:main:main',
        label: 'Pinned conversation',
        pinned: true,
        pinOrder: 1,
      },
      {
        key: 'agent:main:cron:daily-report',
        label: 'Cron: Daily report',
        pinned: false,
      },
    ];
    chatState.sessionLastActivity = {};

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    const pinnedSection = screen.getByTestId('sidebar-pinned-sessions');
    const sessionList = screen.getByTestId('sidebar-session-list');

    expect(pinnedSection).toContainElement(screen.getByTestId('sidebar-session-agent:main:main'));
    expect(sessionList).not.toContainElement(screen.getByTestId('sidebar-session-agent:main:main'));
  });

  it('shows the version and a green status dot below settings when the system is healthy', () => {
    gatewayState.status = { state: 'running', port: 18789 };

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('sidebar-system-summary')).toHaveTextContent('Version');
    expect(screen.getByTestId('sidebar-system-summary')).toHaveClass('bg-transparent');
    expect(screen.getByTestId('sidebar-system-version')).toHaveTextContent('v2026.4.9');
    expect(screen.getByTestId('sidebar-system-status')).toHaveClass('bg-green-500', 'ring-green-500/15');
  });

  it('shows a red status dot below settings when the system is degraded', () => {
    gatewayState.status = { state: 'stopped', port: 18789 };

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('sidebar-system-summary')).toHaveClass('bg-transparent');
    expect(screen.getByTestId('sidebar-system-status')).toHaveClass('bg-red-500', 'ring-red-500/15');
    expect(screen.getByTestId('sidebar-system-status')).toHaveAttribute('aria-label', 'System degraded: stopped');
  });

  it('shows a gateway status hint above new chat with a ticking elapsed timer while the gateway is starting', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-04-15T00:00:00.000Z'));
      gatewayState.status = { state: 'starting' };

      render(
        <MemoryRouter initialEntries={['/']}>
          <Sidebar />
        </MemoryRouter>,
      );

      expect(screen.getByTestId('sidebar-gateway-status-hint')).toHaveTextContent('Gateway starting');
      expect(screen.getByTestId('sidebar-gateway-status-hint')).toHaveClass(
        'border-red-200/80',
        'bg-red-50/95',
        'text-red-600',
      );
      expect(screen.getByTestId('sidebar-gateway-status-elapsed')).toHaveTextContent('(0s)');
      expect(screen.getByTestId('sidebar-gateway-status-elapsed')).toHaveClass('text-red-600/80');
      expect(screen.getByTestId('sidebar-gateway-status-ellipsis')).toHaveTextContent('...');

      act(() => {
        vi.advanceTimersByTime(3000);
      });

      expect(screen.getByTestId('sidebar-gateway-status-elapsed')).toHaveTextContent('(3s)');
    } finally {
      vi.useRealTimers();
    }
  });

  it('highlights new chat before the first message is sent, including while composer draft text exists', () => {
    chatState.currentSessionKey = 'agent:main:session-draft-highlight';
    chatState.messages = [];
    chatState.composerDrafts = {
      'agent:main:session-draft-highlight': {
        text: 'typing but not sent yet',
        attachments: [],
        targetAgentId: null,
      },
    };

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('sidebar-new-chat')).toHaveClass('ring-1');
  });

  it('does not highlight new chat when the active session already has messages', () => {
    chatState.currentSessionKey = 'agent:main:sidebar-layout-a';
    chatState.messages = [{ id: 'm1', role: 'user', content: 'hello' }];

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('sidebar-new-chat')).not.toHaveClass('ring-1');
    expect(screen.getByTestId('sidebar-session-button-agent:main:sidebar-layout-a')).toHaveClass('ring-1');
  });

  it('shows a disconnected gateway hint without elapsed time when the gateway is stopped', () => {
    gatewayState.status = { state: 'stopped' };

    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('sidebar-gateway-status-hint')).toHaveTextContent('Gateway not connected');
    expect(screen.queryByTestId('sidebar-gateway-status-elapsed')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-gateway-status-ellipsis')).not.toBeInTheDocument();
  });
});
