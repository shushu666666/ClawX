import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Bot, Check, Copy, MessageCircle, Plus, RefreshCw, Settings2, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { modalCardClasses, modalOverlayClasses } from '@/components/ui/modal';
import { Switch } from '@/components/ui/switch';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import {
  List,
  ListBody,
  ListEmpty,
  ListHeader,
  ListItem,
  ListItemContent,
  ListItemDescription,
  ListItemLeading,
  ListItemTitle,
  ListItemTrailing,
} from '@/components/ui/list';
import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { useAgentsStore } from '@/stores/agents';
import { useChatStore } from '@/stores/chat';
import { useGatewayStore } from '@/stores/gateway';
import { useProviderStore } from '@/stores/providers';
import { useSkillsStore } from '@/stores/skills';
import { hostApiFetch } from '@/lib/host-api';
import { useBranding } from '@/lib/branding';
import { buildProviderListItems } from '@/lib/provider-accounts';
import { CHANNEL_ICONS, CHANNEL_NAMES, type ChannelType } from '@/types/channel';
import type { AgentSummary, AgentsSnapshot } from '@/types/agent';
import type { ProviderAccount, ProviderVendorInfo, ProviderWithKeyInfo } from '@/lib/providers';
import type { SkillSnapshot } from '@/types/skill';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/layout/PageHeader';
import {
  pageDialogCardClasses,
  pageFormInputClasses,
  pageCompactControlClasses,
  pageIconControlClasses,
  pagePrimaryControlClasses,
} from '@/components/layout/page-tokens';
import telegramIcon from '@/assets/channels/telegram.svg';
import discordIcon from '@/assets/channels/discord.svg';
import whatsappIcon from '@/assets/channels/whatsapp.svg';
import wechatIcon from '@/assets/channels/wechat.svg';
import dingtalkIcon from '@/assets/channels/dingtalk.svg';
import feishuIcon from '@/assets/channels/feishu.svg';
import wecomIcon from '@/assets/channels/wecom.svg';
import qqIcon from '@/assets/channels/qq.svg';

interface RuntimeProviderOption {
  runtimeProviderKey: string;
  accountId: string;
  label: string;
  modelIdPlaceholder?: string;
  configuredModelId?: string;
  suggestedModelIds: string[];
}

type SkillMode = 'default' | 'custom';
type PromptMode = 'persona' | 'rules' | 'identity' | 'user';

const PROMPT_FILE_BY_MODE: Record<PromptMode, string> = {
  persona: 'SOUL.md',
  rules: 'AGENTS.md',
  identity: 'IDENTITY.md',
  user: 'USER.md',
};

const PROMPT_MODES: PromptMode[] = ['persona', 'rules', 'identity', 'user'];

type AgentPromptFileResponse = {
  content?: string;
};

function toSafeText(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fallback;
}

function toSafeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => toSafeText(item)).filter(Boolean);
}

function compareAgentSkillsForInitialDisplay(
  left: SkillSnapshot,
  right: SkillSnapshot,
  initiallySelectedSkills: string[],
): number {
  const score = (skill: SkillSnapshot) => {
    if (skill.enabled) return 0;
    if (isSkillSelected(skill, initiallySelectedSkills)) return 1;
    return 2;
  };
  return score(left) - score(right)
    || left.name.localeCompare(right.name, undefined, { sensitivity: 'base' })
    || left.id.localeCompare(right.id);
}

function isAssignableAgentSkill(skill: SkillSnapshot): boolean {
  return skill.enabled && !skill.isCore;
}

function getSkillAssignmentValue(skill: SkillSnapshot): string {
  return skill.name.trim() || skill.id;
}

function isSkillSelected(skill: SkillSnapshot, selectedSkills: string[]): boolean {
  const assignmentValue = getSkillAssignmentValue(skill);
  return selectedSkills.includes(skill.id) || selectedSkills.includes(assignmentValue);
}

function findSkillByAssignmentValue(skills: SkillSnapshot[], value: string): SkillSnapshot | undefined {
  return skills.find((skill) => skill.id === value || getSkillAssignmentValue(skill) === value);
}

function normalizeSelectedSkillPayload(selectedSkills: string[], skills: SkillSnapshot[]): string[] {
  return Array.from(new Set(
    selectedSkills
      .map((value) => findSkillByAssignmentValue(skills, value)?.name.trim() || value.trim())
      .filter(Boolean),
  ));
}

function resolveRuntimeProviderKey(account: ProviderAccount): string {
  if (account.authMode === 'oauth_browser') {
    if (account.vendorId === 'google') return 'google-gemini-cli';
    if (account.vendorId === 'openai') return 'openai-codex';
  }

  if (account.vendorId === 'custom' || account.vendorId === 'ollama') {
    const suffix = account.id.replace(/-/g, '').slice(0, 8);
    return `${account.vendorId}-${suffix}`;
  }

  if (account.vendorId === 'minimax-portal-cn') {
    return 'minimax-portal';
  }

  return account.vendorId;
}

function formatModelRef(modelRef: string | null | undefined, fallback: string): string {
  const value = (modelRef || '').trim();
  if (!value) return fallback;
  const parts = value.split('/');
  return parts[parts.length - 1] || value;
}

function getAgentSkills(agent: AgentSummary): string[] {
  return Array.isArray(agent.skills) ? agent.skills.filter(Boolean) : [];
}

function skillsPayloadEquals(left: string[] | null, right: string[] | null): boolean {
  if (left === null || right === null) return left === right;
  if (left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

function getAgentModelEditValue(agent: AgentSummary): string {
  return agent.modelSource === 'agent' && agent.modelRef ? agent.modelRef : DEFAULT_MODEL_OPTION_VALUE;
}

function getAgentSkillEditMode(agent: AgentSummary): SkillMode {
  return agent.skillsSource === 'agent' ? 'custom' : 'default';
}

function hasEditedAgentConflict(
  original: AgentSummary,
  latest: AgentSummary,
  changes: {
    name: boolean;
    defaultRole: boolean;
    model: boolean;
    skills: boolean;
  },
): boolean {
  if (changes.name && toSafeText(original.name, original.id) !== toSafeText(latest.name, latest.id)) return true;
  if (changes.defaultRole && original.isDefault !== latest.isDefault) return true;
  if (changes.model && getAgentModelEditValue(original) !== getAgentModelEditValue(latest)) return true;
  if (changes.skills) {
    const originalMode = getAgentSkillEditMode(original);
    const latestMode = getAgentSkillEditMode(latest);
    if (originalMode !== latestMode) return true;
    if (originalMode === 'custom' && !skillsPayloadEquals(getAgentSkills(original), getAgentSkills(latest))) return true;
  }
  return false;
}

function hasConfiguredProviderCredentials(
  account: ProviderAccount,
  statusById: Map<string, ProviderWithKeyInfo>,
): boolean {
  if (account.authMode === 'oauth_device' || account.authMode === 'oauth_browser' || account.authMode === 'local') {
    return true;
  }
  return statusById.get(account.id)?.hasKey ?? false;
}

function buildRuntimeProviderOptions(
  providerAccounts: ProviderAccount[],
  providerStatuses: ProviderWithKeyInfo[],
  providerVendors: ProviderVendorInfo[],
  providerDefaultAccountId: string | null,
): RuntimeProviderOption[] {
  const providerItems = buildProviderListItems(
    providerAccounts,
    providerStatuses,
    providerVendors,
    providerDefaultAccountId,
  );
  const vendorMap = new Map<string, ProviderVendorInfo>(providerVendors.map((vendor) => [vendor.id, vendor]));
  const statusById = new Map<string, ProviderWithKeyInfo>(providerStatuses.map((status) => [status.id, status]));
  const entries = providerAccounts
    .filter((account) => account.enabled && hasConfiguredProviderCredentials(account, statusById))
    .sort((left, right) => {
      if (left.id === providerDefaultAccountId) return -1;
      if (right.id === providerDefaultAccountId) return 1;
      return right.updatedAt.localeCompare(left.updatedAt);
    });

  const deduped = new Map<string, RuntimeProviderOption>();
  for (const account of entries) {
    const runtimeProviderKey = resolveRuntimeProviderKey(account);
    if (!runtimeProviderKey || deduped.has(runtimeProviderKey)) continue;
    const vendor = vendorMap.get(account.vendorId);
    const label = account.label;
    const configuredModelId = account.model
      ? (account.model.startsWith(`${runtimeProviderKey}/`)
        ? account.model.slice(runtimeProviderKey.length + 1)
        : account.model)
      : undefined;
    const suggestedModelIds = providerItems
      .find((item) => item.aliases.some((alias) => alias.id === account.id))
      ?.models
      .map((model) => model.id)
      .filter(Boolean) || [];

    deduped.set(runtimeProviderKey, {
      runtimeProviderKey,
      accountId: account.id,
      label,
      modelIdPlaceholder: vendor?.modelIdPlaceholder,
      configuredModelId,
      suggestedModelIds,
    });
  }

  return [...deduped.values()];
}

export function Agents() {
  const { t } = useTranslation('agents');
  const navigate = useNavigate();
  const branding = useBranding();
  const gatewayStatus = useGatewayStore((state) => state.status);
  const refreshProviderSnapshot = useProviderStore((state) => state.refreshProviderSnapshot);
  const newSession = useChatStore((state) => state.newSession);
  const {
    agents,
    loading,
    error,
    fetchAgents,
    createAgent,
    deleteAgent,
  } = useAgentsStore();
  const [hasCompletedInitialLoad, setHasCompletedInitialLoad] = useState(() => agents.length > 0);

  const [showAddDialog, setShowAddDialog] = useState(false);
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null);
  const [agentToDelete, setAgentToDelete] = useState<AgentSummary | null>(null);

  useEffect(() => {
    let mounted = true;
    void Promise.all([fetchAgents(), refreshProviderSnapshot()]).finally(() => {
      if (mounted) {
        setHasCompletedInitialLoad(true);
      }
    });
    return () => {
      mounted = false;
    };
  }, [fetchAgents, refreshProviderSnapshot]);

  const activeAgent = useMemo(
    () => agents.find((agent) => agent.id === activeAgentId) ?? null,
    [activeAgentId, agents],
  );

  const visibleAgents = useMemo(
    () => [...agents].sort((left, right) => Number(right.isDefault) - Number(left.isDefault)),
    [agents],
  );
  const isUsingStableValue = loading && hasCompletedInitialLoad;
  const handleRefresh = () => {
    void fetchAgents();
  };
  const handleStartChat = useCallback((agent: AgentSummary) => {
    newSession(agent.id);
    navigate('/');
  }, [navigate, newSession]);

  if (loading && !hasCompletedInitialLoad) {
    return (
      <div data-testid="agents-page" className="flex flex-col -m-6 dark:bg-background min-h-[calc(100vh-2.5rem)] items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  return (
    <div data-testid="agents-page" className="flex flex-col -m-6 dark:bg-background h-[calc(100vh-2.5rem)] overflow-hidden">
      <div className="w-full max-w-5xl mx-auto flex flex-col h-full p-10 pt-16">
        <PageHeader
          title={t('title')}
          subtitle={t('subtitle')}
          actions={(
            <>
              <Button
                data-testid="agents-refresh-button"
                variant="outline"
                onClick={handleRefresh}
                className={cn(pagePrimaryControlClasses, 'border-[#d4dceb] bg-white text-[#223047] hover:bg-[#f3f6fb] dark:border-white/10 dark:bg-transparent dark:text-white dark:hover:bg-white/6')}
              >
                <RefreshCw className={cn('h-3.5 w-3.5 mr-2', isUsingStableValue && 'animate-spin')} />
                {t('refresh')}
              </Button>
              <Button
                data-testid="agents-add-button"
                onClick={() => setShowAddDialog(true)}
                className={pagePrimaryControlClasses}
              >
                <Plus className="h-3.5 w-3.5 mr-2" />
                {t('addAgent')}
              </Button>
            </>
          )}
        />

        <div className="flex-1 overflow-y-auto pr-2 pb-10 min-h-0 -mr-2">
          {gatewayStatus.state !== 'running' && (
            <div className="mb-8 p-4 rounded-xl border border-yellow-500/50 bg-yellow-500/10 flex items-center gap-3">
              <AlertCircle className="h-5 w-5 text-yellow-600 dark:text-yellow-400" />
              <span className="text-yellow-700 dark:text-yellow-400 text-sm font-medium">
                {t('gatewayWarning')}
              </span>
            </div>
          )}

          {error && (
            <div className="mb-8 p-4 rounded-xl border border-destructive/50 bg-destructive/10 flex items-center gap-3">
              <AlertCircle className="h-5 w-5 text-destructive" />
              <span className="text-destructive text-sm font-medium">
                {error}
              </span>
            </div>
          )}

          <div
            data-testid="agents-card-grid"
            className="grid grid-cols-1 gap-4 pt-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          >
            {visibleAgents.map((agent) => (
              <AgentCard
                key={agent.id}
                agent={agent}
                onStartChat={() => handleStartChat(agent)}
                onOpenSettings={() => setActiveAgentId(agent.id)}
                onDelete={() => setAgentToDelete(agent)}
              />
            ))}
          </div>
        </div>
      </div>

      {showAddDialog && (
        <AddAgentDialog
          onClose={() => setShowAddDialog(false)}
          onCreate={async (name) => {
            const created = await createAgent(name);
            if (!created) return;
            setShowAddDialog(false);
            toast.success(t('toast.agentCreated'));
          }}
        />
      )}

      {activeAgent && (
        <AgentSettingsModal
          agent={activeAgent}
          onStartChat={() => handleStartChat(activeAgent)}
          onClose={() => setActiveAgentId(null)}
        />
      )}

      <ConfirmDialog
        open={!!agentToDelete}
        title={t('deleteDialog.title')}
        message={agentToDelete ? t('deleteDialog.message', {
          name: agentToDelete.name,
          appName: branding.productName,
        }) : ''}
        confirmLabel={t('deleteDialog.confirmLabel')}
        cancelLabel={t('common:actions.cancel')}
        variant="destructive"
        onConfirm={() => {
          if (!agentToDelete) return;
          const deletedId = agentToDelete.id;
          setAgentToDelete(null);
          void (async () => {
            try {
              const deleted = await deleteAgent(deletedId, { skipImpactConfirm: true });
              if (!deleted) return;
              const chatStore = useChatStore.getState();
              chatStore.purgeAgentSessions(deletedId);
              await chatStore.loadHistory(true);
              if (activeAgentId === deletedId) {
                setActiveAgentId(null);
              }
              toast.success(t('toast.agentDeleted'));
            } catch (error) {
              toast.error(t('toast.agentDeleteFailed', { error: String(error) }));
            }
          })();
        }}
        onCancel={() => setAgentToDelete(null)}
      />
    </div>
  );
}

function AgentOverviewCard({
  agent,
  onStartChat,
  onOpenSettings,
  onDelete,
}: {
  agent: AgentSummary;
  onStartChat: () => void;
  onOpenSettings: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation('agents');
  const safeAgentName = toSafeText(agent.name, agent.id);
  const modelDisplay = formatModelRef(agent.modelRef, t('none'));
  const actionButtonClasses = 'pointer-events-none h-10 w-10 rounded-lg border-black/10 bg-white/78 text-foreground opacity-0 shadow-none transition-all duration-200 hover:bg-black/5 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/[0.08]';

  return (
    <div
      data-testid="agent-overview-card"
      className={cn(
        'group relative flex h-full min-h-[272px] flex-col overflow-hidden rounded-[18px] border px-5 pb-4 pt-5 transition-all',
        'border-black/8 bg-white shadow-[0_18px_40px_rgba(15,23,42,0.08)] hover:-translate-y-0.5 hover:shadow-[0_22px_48px_rgba(15,23,42,0.12)]',
        'dark:border-white/8 dark:bg-white/[0.03] dark:shadow-none dark:hover:bg-white/[0.05]',
        agent.isDefault && 'ring-1 ring-primary/30'
      )}
    >
      {!agent.isDefault && (
        <Button
          variant="ghost"
          size="icon"
          data-testid="agent-delete-button"
          className="absolute right-4 top-4 z-10 h-9 w-9 shrink-0 rounded-xl text-muted-foreground opacity-0 transition-all duration-200 group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive"
          onClick={onDelete}
          title={t('deleteAgent')}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      )}

      <div className="relative flex justify-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-primary shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          <Bot className="h-6 w-6" />
        </div>
        {agent.isDefault && (
          <Badge
            data-testid="agent-default-badge"
            variant="secondary"
            className="absolute left-1/2 top-1/2 ml-9 flex -translate-y-1/2 items-center gap-1 whitespace-nowrap rounded-md border-0 bg-primary/14 px-2.5 py-1 text-[11px] font-medium text-primary shadow-none"
          >
            <Check className="h-3 w-3" />
            {t('defaultBadge')}
          </Badge>
        )}
      </div>

      <div className="mt-5 flex min-h-[28px] items-center justify-center">
        <h2
          data-testid="agent-title"
          className="w-full break-keep px-2 text-center text-[18px] font-semibold leading-7 tracking-[-0.02em] text-foreground"
        >
          {safeAgentName}
        </h2>
      </div>

      <div className="mt-2.5 flex justify-center">
        <Badge
          data-testid="agent-model-name-badge"
          variant="outline"
          title={agent.modelRef || modelDisplay}
          className="rounded-md border-black/10 bg-black/[0.03] px-3 py-1 text-[12px] font-medium text-foreground/82 dark:border-white/10 dark:bg-white/[0.04]"
        >
          {modelDisplay}
        </Badge>
      </div>

      <div className="mt-auto flex items-center justify-center gap-3 pt-6">
        <Button
          data-testid="agent-start-chat-button"
          variant="outline"
          size="icon"
          onClick={onStartChat}
          title={t('startChatWithAgent', { name: safeAgentName })}
          aria-label={t('startChatWithAgent', { name: safeAgentName })}
          className={actionButtonClasses}
        >
          <MessageCircle className="h-4 w-4" />
        </Button>

        <Button
          data-testid="agent-open-settings-button"
          variant="outline"
          size="icon"
          onClick={onOpenSettings}
          title={t('settings')}
          aria-label={t('settings')}
          className={actionButtonClasses}
        >
          <Settings2 className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function AgentCard({
  agent,
  onStartChat,
  onOpenSettings,
  onDelete,
}: {
  agent: AgentSummary;
  onStartChat: () => void;
  onOpenSettings: () => void;
  onDelete: () => void;
}) {
  return (
    <AgentOverviewCard
      agent={agent}
      onStartChat={onStartChat}
      onOpenSettings={onOpenSettings}
      onDelete={onDelete}
    />
  );
}

const inputClasses = cn(pageFormInputClasses, 'font-mono');
const labelClasses = 'text-[14px] text-foreground/80 font-bold';
const DEFAULT_MODEL_OPTION_VALUE = '__default__';

function getInitialSkillMode(agent: AgentSummary): SkillMode {
  return getAgentSkillEditMode(agent);
}

function buildModelSelectOptions(
  runtimeProviderOptions: RuntimeProviderOption[],
  defaultModelRef: string | null,
  currentModelRef: string | null,
  t: (key: string, options?: Record<string, unknown>) => string,
): SearchableSelectOption[] {
  const defaultLabel = defaultModelRef
    ? t('settingsDialog.defaultModelOption', { model: formatModelRef(defaultModelRef, defaultModelRef) })
    : t('settingsDialog.defaultModelOptionEmpty');
  const providerOptions = runtimeProviderOptions.map((provider) => {
    const candidateModelIds = Array.from(new Set([
      provider.configuredModelId,
      ...provider.suggestedModelIds,
    ].filter(Boolean) as string[]));
    return {
      label: provider.label,
      selectable: false,
      children: candidateModelIds.map((modelId) => ({
        value: `${provider.runtimeProviderKey}/${modelId}`,
        label: modelId,
      })),
    };
  });
  const knownValues = new Set(
    providerOptions.flatMap((provider) => provider.children?.map((child) => child.value) || []),
  );
  const customCurrentModel = currentModelRef && currentModelRef !== defaultModelRef && !knownValues.has(currentModelRef)
    ? [{
        value: currentModelRef,
        label: formatModelRef(currentModelRef, currentModelRef),
        description: t('settingsDialog.currentModelOptionDescription'),
      }]
    : [];
  return [
    {
      value: DEFAULT_MODEL_OPTION_VALUE,
      label: defaultLabel,
      description: defaultModelRef ? undefined : t('settingsDialog.defaultModelMissing'),
    },
    ...customCurrentModel,
    ...providerOptions,
  ];
}

function SectionTitle({
  id,
  title,
  action,
}: {
  id: string;
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <h3 id={id} className="text-[16px] font-semibold text-[#223047] dark:text-foreground">
        {title}
      </h3>
      {action}
    </div>
  );
}

function AgentAvatarPreview({
  avatar,
  emoji,
  name,
  size,
}: {
  avatar: string;
  emoji: string;
  name: string;
  size: 'sm' | 'lg';
}) {
  const dimensionClasses = size === 'lg' ? 'h-16 w-16 text-[28px]' : 'h-12 w-12 text-[22px]';
  const initial = (emoji || name.trim().slice(0, 1).toUpperCase() || '?');
  return (
    <div className={cn('shrink-0 overflow-hidden rounded-full border border-primary/18 bg-primary/10 text-primary', dimensionClasses)}>
      {avatar ? (
        <img src={avatar} alt="" className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          {initial}
        </div>
      )}
    </div>
  );
}

function ChannelLogo({ type }: { type: ChannelType }) {
  switch (type) {
    case 'telegram':
      return <img src={telegramIcon} alt="Telegram" className="w-[20px] h-[20px] dark:invert" />;
    case 'discord':
      return <img src={discordIcon} alt="Discord" className="w-[20px] h-[20px] dark:invert" />;
    case 'whatsapp':
      return <img src={whatsappIcon} alt="WhatsApp" className="w-[20px] h-[20px] dark:invert" />;
    case 'wechat':
      return <img src={wechatIcon} alt="WeChat" className="w-[20px] h-[20px] dark:invert" />;
    case 'dingtalk':
      return <img src={dingtalkIcon} alt="DingTalk" className="w-[20px] h-[20px] dark:invert" />;
    case 'feishu':
      return <img src={feishuIcon} alt="Feishu" className="w-[20px] h-[20px] dark:invert" />;
    case 'wecom':
      return <img src={wecomIcon} alt="WeCom" className="w-[20px] h-[20px] dark:invert" />;
    case 'qqbot':
      return <img src={qqIcon} alt="QQ" className="w-[20px] h-[20px] dark:invert" />;
    default:
      return <span className="text-[20px] leading-none">{CHANNEL_ICONS[type] || '💬'}</span>;
  }
}

function AddAgentDialog({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (name: string) => Promise<void>;
}) {
  const { t } = useTranslation('agents');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onCreate(name.trim());
    } catch (error) {
      toast.error(t('toast.agentCreateFailed', { error: String(error) }));
      setSaving(false);
      return;
    }
    setSaving(false);
  };

  return (
    <div data-testid="add-agent-dialog" className={modalOverlayClasses}>
      <Card
        data-testid="add-agent-dialog-card"
        className={cn(modalCardClasses, pageDialogCardClasses, 'max-w-md')}
      >
        <CardHeader className="pb-2 shrink-0">
          <CardTitle className="text-2xl font-serif font-normal tracking-tight">
            {t('createDialog.title')}
          </CardTitle>
          <CardDescription className="text-[15px] mt-1 text-foreground/70">
            {t('createDialog.description')}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex-1 space-y-6 overflow-y-auto p-6 pt-4">
          <div className="space-y-2.5">
            <Label htmlFor="agent-name" className={labelClasses}>{t('createDialog.nameLabel')}</Label>
            <Input
              id="agent-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('createDialog.namePlaceholder')}
              className={inputClasses}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={onClose}
              className={cn(pageCompactControlClasses, 'border-black/10 bg-transparent text-foreground/80 hover:bg-black/5 hover:text-foreground dark:border-white/10 dark:hover:bg-white/5')}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button
              onClick={() => void handleSubmit()}
              data-testid="add-agent-save-button"
              disabled={saving || !name.trim()}
              className={pageCompactControlClasses}
            >
              {saving ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  {t('creating')}
                </>
              ) : (
                t('common:actions.save')
              )}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function AgentSettingsModal({
  agent,
  onStartChat,
  onClose,
}: {
  agent: AgentSummary;
  onStartChat: () => void;
  onClose: () => void;
}) {
  const translation = useTranslation('agents');
  const { t } = translation;
  const { updateAgentDetails, defaultModelRef } = useAgentsStore();
  const gatewayStatus = useGatewayStore((state) => state.status);
  const skills = useSkillsStore((state) => state.skills);
  const fetchSkills = useSkillsStore((state) => state.fetchSkills);
  const providerAccounts = useProviderStore((state) => state.accounts);
  const providerStatuses = useProviderStore((state) => state.statuses);
  const providerVendors = useProviderStore((state) => state.vendors);
  const providerDefaultAccountId = useProviderStore((state) => state.defaultAccountId);
  const safeAgentName = useMemo(() => toSafeText(agent.name, agent.id), [agent.id, agent.name]);
  const safeChannelTypes = useMemo(() => toSafeStringArray(agent.channelTypes), [agent.channelTypes]);
  const safeSkillIds = useMemo(() => getAgentSkills(agent), [agent]);
  const initialSkillMode = useMemo(() => getInitialSkillMode(agent), [agent]);
  const initialIdentity = useMemo(() => ({
    emoji: toSafeText(agent.identity?.emoji),
    avatar: toSafeText(agent.identity?.avatar),
  }), [agent.identity?.avatar, agent.identity?.emoji]);
  const initialModelValue = agent.modelSource === 'agent' && agent.modelRef ? agent.modelRef : DEFAULT_MODEL_OPTION_VALUE;
  const [name, setName] = useState(safeAgentName);
  const [setAsDefaultRole, setSetAsDefaultRole] = useState(agent.isDefault);
  const [selectedModelValue, setSelectedModelValue] = useState(initialModelValue);
  const [promptMode, setPromptMode] = useState<PromptMode>('persona');
  const [promptContents, setPromptContents] = useState<Partial<Record<PromptMode, string>>>({});
  const [initialPromptContents, setInitialPromptContents] = useState<Partial<Record<PromptMode, string>>>({});
  const [promptLoading, setPromptLoading] = useState(false);
  const [promptError, setPromptError] = useState(false);
  const [skillMode, setSkillMode] = useState<SkillMode>(initialSkillMode);
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>(safeSkillIds);
  const [agentSkillOptions, setAgentSkillOptions] = useState<SkillSnapshot[] | null>(null);
  const [agentSkillOptionsLoading, setAgentSkillOptionsLoading] = useState(false);
  const [agentSkillOptionsError, setAgentSkillOptionsError] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [showConflictConfirm, setShowConflictConfirm] = useState(false);

  useEffect(() => {
    setName(safeAgentName);
    setSetAsDefaultRole(agent.isDefault);
    setSelectedModelValue(initialModelValue);
    setPromptMode('persona');
    setPromptContents({});
    setInitialPromptContents({});
    setPromptLoading(false);
    setPromptError(false);
    setSkillMode(initialSkillMode);
    setSelectedSkillIds(safeSkillIds);
  }, [
    agent.id,
    agent.isDefault,
    initialModelValue,
    initialSkillMode,
    safeAgentName,
    safeSkillIds,
  ]);

  const isGatewayRunning = gatewayStatus.state === 'running';

  useEffect(() => {
    if (promptContents[promptMode] !== undefined) return;
    let cancelled = false;
    setPromptLoading(true);
    setPromptError(false);
    const fileName = PROMPT_FILE_BY_MODE[promptMode];
    void hostApiFetch<AgentPromptFileResponse>(
      `/api/agents/${encodeURIComponent(agent.id)}/prompt-files/${encodeURIComponent(fileName)}`,
    )
      .then((file) => {
        if (cancelled) return;
        const content = toSafeText(file.content);
        setPromptContents((current) => ({ ...current, [promptMode]: content }));
        setInitialPromptContents((current) => ({ ...current, [promptMode]: content }));
      })
      .catch(() => {
        if (!cancelled) setPromptError(true);
      })
      .finally(() => {
        if (!cancelled) setPromptLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [agent.id, promptContents, promptMode]);

  useEffect(() => {
    if (isGatewayRunning) {
      void fetchSkills(true);
    }
  }, [fetchSkills, isGatewayRunning]);

  useEffect(() => {
    if (skillMode !== 'custom' || !isGatewayRunning) {
      setAgentSkillOptions(null);
      setAgentSkillOptionsLoading(false);
      setAgentSkillOptionsError(false);
      return;
    }
    let cancelled = false;
    setAgentSkillOptions(null);
    setAgentSkillOptionsLoading(true);
    setAgentSkillOptionsError(false);
    void hostApiFetch<SkillSnapshot[]>(`/api/skills?agentId=${encodeURIComponent(agent.id)}`)
      .then((nextSkills) => {
        if (!cancelled) {
          setAgentSkillOptions(Array.isArray(nextSkills) ? nextSkills : []);
          setAgentSkillOptionsError(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAgentSkillOptions(null);
          setAgentSkillOptionsError(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAgentSkillOptionsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [agent.id, isGatewayRunning, skillMode]);

  const runtimeProviderOptions = useMemo(
    () => buildRuntimeProviderOptions(
      providerAccounts,
      providerStatuses,
      providerVendors,
      providerDefaultAccountId,
    ),
    [providerAccounts, providerDefaultAccountId, providerStatuses, providerVendors],
  );
  const modelOptions = useMemo(
    () => buildModelSelectOptions(runtimeProviderOptions, defaultModelRef, agent.modelRef, t),
    [agent.modelRef, defaultModelRef, runtimeProviderOptions, t],
  );
  const detailSkills = useMemo(() => {
    if (!agentSkillOptions) return skills;
    const knownValues = new Set<string>();
    for (const skill of agentSkillOptions) {
      knownValues.add(skill.id);
      knownValues.add(getSkillAssignmentValue(skill));
    }
    const selectedFallbackSkills = skills.filter((skill) => (
      isSkillSelected(skill, selectedSkillIds)
      && !knownValues.has(skill.id)
      && !knownValues.has(getSkillAssignmentValue(skill))
    ));
    return [...agentSkillOptions, ...selectedFallbackSkills];
  }, [agentSkillOptions, selectedSkillIds, skills]);
  const assignableSkills = useMemo(
    () => detailSkills
      .filter((skill) => isAssignableAgentSkill(skill) || isSkillSelected(skill, selectedSkillIds))
      .sort((left, right) => compareAgentSkillsForInitialDisplay(left, right, safeSkillIds)),
    [detailSkills, safeSkillIds, selectedSkillIds],
  );
  const selectedSkillDetails = selectedSkillIds
    .map((skillId) => findSkillByAssignmentValue(detailSkills, skillId))
    .filter(Boolean) as SkillSnapshot[];
  const availableSkillOptions = assignableSkills
    .filter((skill) => !isSkillSelected(skill, selectedSkillIds))
    .map((skill) => ({
      value: getSkillAssignmentValue(skill),
      label: skill.name,
      description: skill.description || skill.id,
    }));
  const skillRuntimeStatusText = !isGatewayRunning
    ? t('settingsDialog.runtimePending')
    : agentSkillOptionsLoading
      ? t('settingsDialog.skillsLoading')
      : agentSkillOptionsError
        ? t('settingsDialog.skillsUnavailable')
        : null;
  const isAddSkillDisabled = !isGatewayRunning || agentSkillOptionsLoading || agentSkillOptionsError;
  const assignedChannelItems = useMemo(() => {
    const dedupedChannelTypes = Array.from(new Set(safeChannelTypes));
    return dedupedChannelTypes.map((channelType) => {
      const type = channelType as ChannelType;
      const channelName = CHANNEL_NAMES[type] || channelType;
      return {
        key: channelType,
        type,
        channelName,
        channelInfo: channelName === channelType ? t('settingsDialog.channelConfigured') : channelType,
      };
    });
  }, [safeChannelTypes, t]);
  const selectedModelRef = selectedModelValue === DEFAULT_MODEL_OPTION_VALUE ? null : selectedModelValue;
  const hasNameChanges = name.trim() !== safeAgentName;
  const hasDefaultChanges = setAsDefaultRole && !agent.isDefault;
  const hasModelChanges = selectedModelValue !== initialModelValue;
  const normalizedSelectedSkillPayload = normalizeSelectedSkillPayload(selectedSkillIds, detailSkills);
  const nextSkillsPayload = skillMode === 'default'
    ? null
    : normalizedSelectedSkillPayload;
  const hasSkillsChanges = skillMode !== initialSkillMode
    || (skillMode === 'custom' && !skillsPayloadEquals(normalizedSelectedSkillPayload, safeSkillIds));
  const changedPromptModes = PROMPT_MODES.filter((mode) => (
    promptContents[mode] !== undefined
    && promptContents[mode] !== initialPromptContents[mode]
  ));
  const hasPromptChanges = changedPromptModes.length > 0;
  const hasConfigChanges = hasNameChanges || hasDefaultChanges || hasModelChanges || hasSkillsChanges;
  const hasPendingChanges = hasConfigChanges || hasPromptChanges;

  const handleRequestClose = () => {
    if (savingDetails) return;
    if (hasPendingChanges) {
      setShowCloseConfirm(true);
      return;
    }
    onClose();
  };

  const handleDiscardAndClose = () => {
    setShowCloseConfirm(false);
    setName(safeAgentName);
    setSetAsDefaultRole(agent.isDefault);
    setSelectedModelValue(initialModelValue);
    setPromptContents(initialPromptContents);
    setSkillMode(initialSkillMode);
    setSelectedSkillIds(safeSkillIds);
    onClose();
  };

  const handleToggleSkill = (skillId: string) => {
    if (skillMode !== 'custom') return;
    const skill = findSkillByAssignmentValue(detailSkills, skillId);
    const assignmentValue = skill ? getSkillAssignmentValue(skill) : skillId;
    const matchingValues = new Set([
      skillId,
      assignmentValue,
      skill?.id,
    ].filter((value): value is string => Boolean(value)));
    setSelectedSkillIds((current) => (
      current.some((id) => matchingValues.has(id))
        ? current.filter((id) => !matchingValues.has(id))
        : [...current, assignmentValue]
    ));
  };

  const handleSaveDetails = async (skipConflictCheck = false) => {
    if (!name.trim()) {
      toast.error(t('toast.agentNameRequired'));
      return;
    }
    if (!hasPendingChanges) {
      onClose();
      return;
    }
    setSavingDetails(true);
    try {
      if (!skipConflictCheck && hasConfigChanges) {
        const latestSnapshot = await hostApiFetch<AgentsSnapshot & { success?: boolean }>('/api/agents');
        const latestAgent = latestSnapshot.agents?.find((item) => item.id === agent.id);
        if (!latestAgent) {
          toast.error(t('toast.agentMissingDuringSave'));
          return;
        }
        if (hasEditedAgentConflict(agent, latestAgent, {
          name: hasNameChanges,
          defaultRole: hasDefaultChanges,
          model: hasModelChanges,
          skills: hasSkillsChanges,
        })) {
          setShowConflictConfirm(true);
          return;
        }
      }
      setShowConflictConfirm(false);
      if (hasConfigChanges) {
        const updated = await updateAgentDetails(agent.id, {
          ...(hasNameChanges ? { name: name.trim() } : {}),
          ...(hasDefaultChanges ? { setAsDefault: true } : {}),
          ...(hasModelChanges ? { modelRef: selectedModelRef } : {}),
          ...(hasSkillsChanges ? { skills: nextSkillsPayload } : {}),
        });
        if (!updated) return;
      }
      if (changedPromptModes.length > 0) {
        await Promise.all(changedPromptModes.map((mode) => hostApiFetch<AgentPromptFileResponse>(
          `/api/agents/${encodeURIComponent(agent.id)}/prompt-files/${encodeURIComponent(PROMPT_FILE_BY_MODE[mode])}`,
          {
            method: 'PUT',
            body: JSON.stringify({ content: promptContents[mode] ?? '' }),
          },
        )));
        setInitialPromptContents((current) => {
          const next = { ...current };
          for (const mode of changedPromptModes) {
            next[mode] = promptContents[mode] ?? '';
          }
          return next;
        });
      }
      toast.success(t('toast.agentDetailsUpdated'));
      onClose();
    } catch (error) {
      toast.error(t('toast.agentDetailsUpdateFailed', { error: String(error) }));
    } finally {
      setSavingDetails(false);
    }
  };

  const modelHelperText = selectedModelValue === DEFAULT_MODEL_OPTION_VALUE && !defaultModelRef
    ? t('settingsDialog.defaultModelMissing')
    : null;

return (
    <div className={modalOverlayClasses}>
      <Card
        data-testid="agent-detail-dialog"
        className={cn(
          modalCardClasses,
          pageDialogCardClasses,
          'max-h-[84vh] max-w-4xl text-[#223047] dark:text-foreground shadow-2xl rounded-2xl',
        )}
      >
        <CardHeader data-testid="agent-detail-header" className="shrink-0 border-b border-[#e8edf5] px-8 py-4 dark:border-white/10">
          <div className="mx-auto flex w-full max-w-[800px] items-center justify-between gap-8">
            <div className="flex min-w-0 items-center gap-5">
              <AgentAvatarPreview avatar={initialIdentity.avatar} emoji={initialIdentity.emoji} name={name || safeAgentName} size="sm" />
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="relative inline-block max-w-[320px] min-w-[2ch] overflow-hidden border-b-2 border-[#d6deea] align-middle focus-within:border-blue-500 dark:border-white/20 dark:focus-within:border-blue-400">
                    <span
                      aria-hidden="true"
                      className="invisible block whitespace-pre text-[22px] font-semibold leading-9"
                    >
                      {name || ' '}
                    </span>
                    <input
                      data-testid="agent-name-input"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      aria-label={t('settingsDialog.nameLabel')}
                      className="absolute inset-0 h-full w-full rounded-none border-0 bg-transparent p-0 text-left text-[22px] font-semibold leading-9 text-[#223047] shadow-none outline-none placeholder:text-[#607089] dark:text-foreground"
                    />
                  </span>
                  <Badge variant="secondary" className="shrink-0 rounded-md bg-[#f5f7fb] px-2 py-0.5 text-[11px] text-[#607089]">
                    {t('settingsDialog.draftTag')}
                  </Badge>
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <Button
                variant="ghost"
                size="icon"
                disabled={!isGatewayRunning}
                onClick={onStartChat}
                title={t('startChatWithAgent', { name: safeAgentName })}
                aria-label={t('startChatWithAgent', { name: safeAgentName })}
                className={cn(pageIconControlClasses, 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-white/60 dark:hover:bg-white/[0.05] dark:hover:text-white')}
              >
                <MessageCircle className="h-5 w-5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                disabled
                title={t('common:actions.copy')}
                aria-label={t('common:actions.copy')}
                className={cn(pageIconControlClasses, 'text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-45 dark:text-white/60 dark:hover:bg-white/[0.05] dark:hover:text-white')}
              >
                <Copy className="h-5 w-5" />
              </Button>
              <Button
                data-testid="agent-settings-close-button"
                variant="ghost"
                size="icon"
                onClick={handleRequestClose}
                className={cn(pageIconControlClasses, 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-white/60 dark:hover:bg-white/[0.05] dark:hover:text-white')}
                aria-label={t('settingsDialog.close')}
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent data-testid="agent-detail-body" className="min-h-0 flex-1 overflow-y-auto px-10 py-8">
          <div className="mx-auto w-full max-w-[640px] divide-y divide-[#edf1f6]/60 dark:divide-white/10">
            {!isGatewayRunning ? (
              <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] leading-5 text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-100">
                {t('settingsDialog.runtimePending')}
              </div>
            ) : null}

            {/* 默认开关 - 左右两端对齐 */}
            <section className="flex items-center justify-between gap-5 py-6" aria-labelledby="agent-default-title">
              <SectionTitle id="agent-default-title" title={t('settingsDialog.defaultShortTitle')} />
              <div className="flex shrink-0 items-center">
                <Switch
                  data-testid="agent-default-switch"
                  checked={setAsDefaultRole}
                  disabled={agent.isDefault}
                  onCheckedChange={setSetAsDefaultRole}
                  aria-label={t('settingsDialog.setAsDefaultRole')}
                  className="scale-110" // 稍微放大开关以契合苹果风格
                />
              </div>
            </section>

            {/* 模型选项 - 左右两端对齐 */}
            <section className="flex items-center justify-between gap-5 py-6" aria-labelledby="agent-model-title">
              <SectionTitle id="agent-model-title" title={t('settingsDialog.modelLabel')} />
              <div className="flex flex-1 justify-end">
                <div className="w-full max-w-[200px] space-y-2">
                <SearchableSelect
                  data-testid="agent-model-select"
                  value={selectedModelValue}
                  options={modelOptions}
                  onValueChange={(value) => setSelectedModelValue(value || DEFAULT_MODEL_OPTION_VALUE)}
                  placeholder={t('settingsDialog.modelProviderPlaceholder')}
                  searchPlaceholder={t('settingsDialog.modelSearchPlaceholder')}
                  emptyText={t('settingsDialog.modelProviderEmpty')}
                  hideScrollbar
                  triggerClassName="h-11 rounded-xl border-[#e2e8f0] bg-[#f8fafc] text-[14px] text-[#223047] shadow-sm hover:bg-gray-50 transition-colors dark:border-white/10 dark:bg-white/5 dark:text-foreground dark:hover:bg-white/10"
                />
                {modelHelperText ? (
                  <p className="text-[13px] text-[#64748b] pl-2">{modelHelperText}</p>
                ) : null}
                </div>
              </div>
            </section>

            {/* 提示词 - 右侧切换文件，下面编辑内容 */}
            <section className="py-6" aria-labelledby="agent-prompt-title">
              <div className="flex items-center justify-between gap-5">
                <SectionTitle id="agent-prompt-title" title={t('settingsDialog.promptTitle')} />
                <RadioGroup
                  value={promptMode}
                  onValueChange={(value) => setPromptMode(value as PromptMode)}
                  className="flex shrink-0 items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.06]"
                  aria-label={t('settingsDialog.promptModeLabel')}
                >
                  {PROMPT_MODES.map((mode) => (
                    <label
                      key={mode}
                      className={cn(
                        'flex h-8 cursor-pointer items-center rounded-lg px-3 text-[12px] font-medium text-slate-500 transition-colors',
                        promptMode === mode && 'bg-white text-slate-900 shadow-sm dark:bg-white/[0.12] dark:text-white',
                      )}
                    >
                      <RadioGroupItem value={mode} className="sr-only" />
                      {t(`settingsDialog.promptModes.${mode}`)}
                    </label>
                  ))}
                </RadioGroup>
              </div>
              <div className="mt-4 pl-10">
                <Textarea
                  data-testid="agent-persona-textarea"
                  value={promptContents[promptMode] ?? ''}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    setPromptContents((current) => ({ ...current, [promptMode]: nextValue }));
                  }}
                  placeholder={promptLoading
                    ? t('settingsDialog.promptLoading')
                    : promptError
                      ? t('settingsDialog.promptUnavailable')
                      : t(`settingsDialog.promptPlaceholders.${promptMode}`)}
                  disabled={promptLoading}
                  className="h-64 resize-none overflow-y-auto rounded-xl border-[#e2e8f0] bg-[#f8fafc] p-4 text-[14px] leading-relaxed shadow-sm transition-colors focus-visible:border-[#cbd5e1] focus-visible:bg-white focus-visible:ring-4 focus-visible:ring-black/5 focus-visible:ring-offset-0 dark:border-white/10 dark:bg-white/5 dark:focus-visible:border-white/20 dark:focus-visible:bg-transparent dark:focus-visible:ring-white/10"
                />
              </div>
            </section>

            {/* 技能 - 上下布局，子项缩进 */}
            <section className="py-6" aria-labelledby="agent-skills-title">
              <div className="flex items-center justify-between gap-5">
                <SectionTitle id="agent-skills-title" title={t('settingsDialog.skillsShortTitle')} />
                <RadioGroup
                  value={skillMode}
                  onValueChange={(value) => setSkillMode(value as SkillMode)}
                  className="flex shrink-0 items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.06]"
                  aria-label={t('settingsDialog.skillsModeLabel')}
                >
                  {(['default', 'custom'] as const).map((mode) => (
                    <label
                      key={mode}
                      className={cn(
                        'flex h-8 cursor-pointer items-center rounded-lg px-3 text-[12px] font-medium text-slate-500 transition-colors',
                        skillMode === mode && 'bg-white text-slate-900 shadow-sm dark:bg-white/[0.12] dark:text-white',
                      )}
                    >
                      <RadioGroupItem value={mode} className="sr-only" />
                      {t(`settingsDialog.skillsModes.${mode}.label`)}
                    </label>
                  ))}
                </RadioGroup>
              </div>
              <div className="mt-4 space-y-4 pl-10">
                {skillMode === 'custom' ? (
                  <>
                    <List data-testid="agent-skills-tags">
                      <ListHeader className="grid grid-cols-[minmax(0,1fr)_90px_40px] gap-4">
                        <span>{t('settingsDialog.skillNameColumn', '名称')}</span>
                        <span>{t('settingsDialog.skillVersionColumn', '版本')}</span>
                        <SearchableSelect
                          value={null}
                          options={availableSkillOptions}
                          onValueChange={(value) => {
                            if (value) handleToggleSkill(value);
                          }}
                          placeholder={t('settingsDialog.addSkillPlaceholder')}
                          searchPlaceholder={t('settingsDialog.skillsSearchPlaceholder')}
                          emptyText={t('settingsDialog.skillsNoMatch')}
                          clearable={false}
                          disabled={isAddSkillDisabled}
                          dropdownMinWidth={280}
                          triggerAriaLabel={t('settingsDialog.addSkillPlaceholder')}
                          className="w-auto justify-self-end"
                          triggerClassName="h-8 w-auto justify-center rounded-lg border-[#e2e8f0] bg-white px-3 text-[12px] font-medium text-[#475569] shadow-sm hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-white/70 dark:hover:bg-white/10"
                          triggerContent={t('settingsDialog.addSkillButton')}
                        />
                      </ListHeader>
                      {skillRuntimeStatusText ? (
                        <div className="border-b border-[#edf1f6] px-4 py-2 text-[12px] text-[#64748b] dark:border-white/10 dark:text-white/55">
                          {skillRuntimeStatusText}
                        </div>
                      ) : null}
                      <ListBody className="h-96">
                        {selectedSkillDetails.length === 0 ? (
                          <ListEmpty>
                            {t('settingsDialog.skillsEmptyReadonly')}
                          </ListEmpty>
                        ) : selectedSkillDetails.map((skill) => (
                          <ListItem
                            key={skill.id}
                            className="grid grid-cols-[minmax(0,1fr)_90px_40px] items-center gap-4 py-2.5"
                          >
                            <ListItemContent>
                              <ListItemTitle>
                                <span className="truncate text-[14px] font-semibold text-[#334155] dark:text-foreground">
                                  {skill.name}
                                </span>
                              </ListItemTitle>
                            </ListItemContent>
                            <span className="font-mono text-[12px] text-[#64748b]">
                              v{skill.version || '1.0.0'}
                            </span>
                            <ListItemTrailing className="justify-end">
                              <button
                                type="button"
                                onClick={() => handleToggleSkill(getSkillAssignmentValue(skill))}
                                className="shrink-0 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/20 dark:hover:text-white"
                                aria-label={t('settingsDialog.removeSkillLabel', { skill: skill.name })}
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </ListItemTrailing>
                          </ListItem>
                        ))}
                      </ListBody>
                    </List>
                  </>
                ) : (
                  <p className="text-[13px] leading-5 text-[#64748b]">
                    {t('settingsDialog.skillsModes.default.description')}
                  </p>
                )}
              </div>
            </section>

            {/* 通道 - 上下布局，展示已配置的通道和信息 */}
            <section className="py-6" aria-labelledby="agent-channels-title">
              <SectionTitle id="agent-channels-title" title={t('settingsDialog.channelsShortTitle')} />
              <div className="mt-4 pl-6">
                {assignedChannelItems.length > 0 ? (
                  <List>
                    {assignedChannelItems.map((item) => (
                      <ListItem
                        key={item.key}
                        className="items-center"
                      >
                        <ListItemLeading>
                          <ChannelLogo type={item.type} />
                        </ListItemLeading>
                        <ListItemContent>
                          <ListItemTitle>
                            {item.channelName}
                          </ListItemTitle>
                          <ListItemDescription className="line-clamp-1">
                            {item.channelInfo}
                          </ListItemDescription>
                        </ListItemContent>
                      </ListItem>
                    ))}
                  </List>
                ) : (
                  <List>
                    <ListEmpty>{t('settingsDialog.channelsEmpty', '暂无已配置的通道')}</ListEmpty>
                  </List>
                )}
              </div>
            </section>

          </div>
        </CardContent>
        <CardFooter data-testid="agent-detail-footer" className="shrink-0 border-t border-[#e8edf5]/60 bg-background/95 px-10 py-4 dark:border-white/10 dark:bg-card/95">
          <div className="mx-auto flex w-full max-w-[800px] items-center justify-end gap-3">
            <Button
              data-testid="agent-detail-cancel-button"
              type="button"
              variant="outline"
              onClick={handleRequestClose}
              className={cn(pagePrimaryControlClasses, 'border-[#d6deea] text-[#607089] hover:bg-[#f5f7fb]')}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button
              data-testid="agent-detail-save-button"
              type="button"
              onClick={() => void handleSaveDetails()}
              disabled={savingDetails || !name.trim()}
              className={cn(pagePrimaryControlClasses, 'bg-[#0052cc] text-white hover:bg-[#0047b3]')}
            >
              {savingDetails ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : null}
              {t('settingsDialog.saveAndClose')}
            </Button>
          </div>
        </CardFooter>
      </Card>
      <ConfirmDialog
        open={showCloseConfirm}
        title={t('settingsDialog.unsavedChangesTitle')}
        message={t('settingsDialog.unsavedChangesMessage')}
        confirmLabel={t('settingsDialog.confirmSaveAndClose')}
        cancelLabel={t('settingsDialog.discardAndClose')}
        onConfirm={() => handleSaveDetails()}
        onCancel={handleDiscardAndClose}
        onDismiss={() => setShowCloseConfirm(false)}
        dismissLabel={t('settingsDialog.continueEditing')}
      />
      <ConfirmDialog
        open={showConflictConfirm}
        title={t('settingsDialog.conflictTitle')}
        message={t('settingsDialog.conflictMessage')}
        confirmLabel={t('settingsDialog.conflictOverwrite')}
        cancelLabel={t('settingsDialog.continueEditing')}
        onConfirm={() => handleSaveDetails(true)}
        onCancel={() => setShowConflictConfirm(false)}
        onDismiss={() => setShowConflictConfirm(false)}
        dismissLabel={t('settingsDialog.continueEditing')}
      />
    </div>
  );
}

export default Agents;
