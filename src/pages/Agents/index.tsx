import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Bot, Check, MessageCircle, Plus, RefreshCw, Search, Settings2, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { modalCardClasses, modalOverlayClasses } from '@/components/ui/modal';
import { Switch } from '@/components/ui/switch';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  List,
  ListEmpty,
  ListItem,
  ListItemContent,
  ListItemDescription,
  ListItemLeading,
  ListItemTitle,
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
  pagePrimaryInputClasses,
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

type AgentOverviewExtra = {
  profileType: string;
  objective: string;
  description: string;
  boundaries: string;
  outputContract: string;
};

type AgentSessionsListResponse = {
  sessions?: Array<{
    key?: unknown;
    label?: unknown;
    title?: unknown;
    preview?: unknown;
    updatedAt?: unknown;
    model?: unknown;
  }>;
};

type AgentPromptFileResponse = {
  content?: string;
};

const AGENT_OVERVIEW_EXTRA_BEGIN = '<!-- clawx:agent-overview-extra:begin -->';
const AGENT_OVERVIEW_EXTRA_END = '<!-- clawx:agent-overview-extra:end -->';

const EMPTY_AGENT_OVERVIEW_EXTRA: AgentOverviewExtra = {
  profileType: '',
  objective: '',
  description: '',
  boundaries: '',
  outputContract: '',
};

type AgentRecentSession = {
  key: string;
  label: string;
  preview: string | null;
  updatedAt: number | null;
  model: string | null;
  status: 'active' | 'idle';
};

type LegacyWorkflowStep = {
  key: string;
  type: string;
  title: string;
  target: string | null;
  inputSpec: string | null;
  outputSpec: string | null;
  modelRef: string | null;
  code: string | null;
  onFailure: string | null;
  raw: string | null;
};

type LegacyWorkflowDisplay = {
  steps: LegacyWorkflowStep[];
  triggerModes: string[];
  rawWorkflow: string | null;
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

function formatSessionTime(updatedAt: number | null, fallback: string): string {
  if (!updatedAt) return fallback;
  return new Date(updatedAt).toLocaleString();
}

function inferSessionStatus(updatedAt: number | null): 'active' | 'idle' {
  if (!updatedAt) return 'idle';
  return Date.now() - updatedAt < 1000 * 60 * 30 ? 'active' : 'idle';
}

function toRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function stringifyLegacyValue(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function getLegacyWorkflowDisplay(agent: AgentSummary): LegacyWorkflowDisplay {
  const agentRecord = agent as unknown as Record<string, unknown>;
  const workflowNodesValue = agentRecord.workflowNodes;
  const workflowStepsValue = agentRecord.workflowSteps;
  const triggerModesValue = agentRecord.triggerModes;
  const workflowValue = agentRecord.workflow;
  const rawWorkflow = stringifyLegacyValue(workflowValue);

  const nodeValues = Array.isArray(workflowNodesValue)
    ? workflowNodesValue
    : (Array.isArray(workflowStepsValue) ? workflowStepsValue : []);
  const steps = nodeValues.map((value, index): LegacyWorkflowStep => {
    const record = toRecord(value);
    if (!record) {
      return {
        key: `legacy-step-${index}`,
        type: 'unknown',
        title: stringifyLegacyValue(value) || `Step ${index + 1}`,
        target: null,
        inputSpec: null,
        outputSpec: null,
        modelRef: null,
        code: null,
        onFailure: null,
        raw: stringifyLegacyValue(value),
      };
    }
    const title = toSafeText(record.title)
      || toSafeText(record.name)
      || toSafeText(record.label)
      || `Step ${index + 1}`;
    return {
      key: toSafeText(record.id) || `legacy-step-${index}`,
      type: toSafeText(record.type, 'unknown'),
      title,
      target: stringifyLegacyValue(record.target),
      inputSpec: stringifyLegacyValue(record.inputSpec),
      outputSpec: stringifyLegacyValue(record.outputSpec),
      modelRef: stringifyLegacyValue(record.modelRef),
      code: stringifyLegacyValue(record.code),
      onFailure: stringifyLegacyValue(record.onFailure),
      raw: stringifyLegacyValue(record),
    };
  });

  const triggerModes = toSafeStringArray(triggerModesValue);
  return { steps, triggerModes, rawWorkflow };
}

function parseAgentOverviewExtra(content: string): AgentOverviewExtra {
  const beginIdx = content.indexOf(AGENT_OVERVIEW_EXTRA_BEGIN);
  const endIdx = content.indexOf(AGENT_OVERVIEW_EXTRA_END);
  if (beginIdx < 0 || endIdx < 0 || endIdx <= beginIdx) {
    return { ...EMPTY_AGENT_OVERVIEW_EXTRA };
  }
  const rawBlock = content
    .slice(beginIdx + AGENT_OVERVIEW_EXTRA_BEGIN.length, endIdx)
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(rawBlock) as Partial<Record<keyof AgentOverviewExtra, unknown>>;
    return {
      profileType: toSafeText(parsed.profileType) || 'specialist',
      objective: toSafeText(parsed.objective),
      description: toSafeText(parsed.description),
      boundaries: toSafeText(parsed.boundaries),
      outputContract: toSafeText(parsed.outputContract),
    };
  } catch {
    return { ...EMPTY_AGENT_OVERVIEW_EXTRA };
  }
}

function replaceAgentOverviewExtra(content: string, extra: AgentOverviewExtra): string {
  const block = [
    AGENT_OVERVIEW_EXTRA_BEGIN,
    JSON.stringify(extra, null, 2),
    AGENT_OVERVIEW_EXTRA_END,
  ].join('\n');
  const beginIdx = content.indexOf(AGENT_OVERVIEW_EXTRA_BEGIN);
  const endIdx = content.indexOf(AGENT_OVERVIEW_EXTRA_END);
  if (beginIdx >= 0 && endIdx > beginIdx) {
    return `${content.slice(0, beginIdx)}${block}${content.slice(endIdx + AGENT_OVERVIEW_EXTRA_END.length)}`;
  }
  const trimmed = content.trimEnd();
  return `${trimmed}${trimmed ? '\n\n' : ''}${block}\n`;
}

function agentOverviewExtraEquals(left: AgentOverviewExtra, right: AgentOverviewExtra): boolean {
  return left.profileType === right.profileType
    && left.objective === right.objective
    && left.description === right.description
    && left.boundaries === right.boundaries
    && left.outputContract === right.outputContract;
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
  const [agentOverviewExtras, setAgentOverviewExtras] = useState<Record<string, AgentOverviewExtra>>({});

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

  useEffect(() => {
    let cancelled = false;
    const loadOverviewExtras = async () => {
      const entries = await Promise.all(agents.map(async (agent) => {
        try {
          const file = await hostApiFetch<AgentPromptFileResponse>(
            `/api/agents/${encodeURIComponent(agent.id)}/prompt-files/AGENTS.md`,
          );
          return [agent.id, parseAgentOverviewExtra(toSafeText(file.content))] as const;
        } catch {
          return [agent.id, { ...EMPTY_AGENT_OVERVIEW_EXTRA }] as const;
        }
      }));
      if (!cancelled) {
        setAgentOverviewExtras(Object.fromEntries(entries));
      }
    };
    void loadOverviewExtras();
    return () => {
      cancelled = true;
    };
  }, [agents]);

  const getProfileTypeLabel = useCallback((profileType: string | undefined) => {
    const value = (profileType || '').trim() || 'specialist';
    return t(`settingsDialog.profileTypes.${value}`, { defaultValue: value });
  }, [t]);
  const getRoleDescription = useCallback((overviewExtra: AgentOverviewExtra | undefined) => {
    const profileType = (overviewExtra?.profileType || '').trim() || 'specialist';
    return (overviewExtra?.description || '').trim()
      || (overviewExtra?.objective || '').trim()
      || t(`settingsDialog.profileTypeDescriptions.${profileType}`, {
        defaultValue: t('settingsDialog.profileTypeDescriptions.specialist'),
      });
  }, [t]);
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
                profileTypeLabel={getProfileTypeLabel(agentOverviewExtras[agent.id]?.profileType)}
                roleDescription={getRoleDescription(agentOverviewExtras[agent.id])}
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
          onOverviewExtraSaved={(nextOverviewExtra) => {
            setAgentOverviewExtras((current) => ({
              ...current,
              [activeAgent.id]: nextOverviewExtra,
            }));
          }}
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
  profileTypeLabel,
  roleDescription,
  onStartChat,
  onOpenSettings,
  onDelete,
}: {
  agent: AgentSummary;
  profileTypeLabel: string;
  roleDescription: string;
  onStartChat: () => void;
  onOpenSettings: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation('agents');
  const safeAgentName = toSafeText(agent.name, agent.id);
  const actionButtonClasses = 'h-10 w-full rounded-lg border-black/10 bg-white/70 text-[13px] font-medium text-foreground opacity-0 shadow-none transition-all duration-200 hover:bg-black/5 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 dark:border-white/10 dark:bg-white/[0.04] dark:hover:bg-white/[0.08]';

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
          data-testid="agent-role-type-badge"
          variant="outline"
          title={profileTypeLabel}
          className="rounded-md border-black/10 bg-black/[0.03] px-3 py-1 text-[12px] font-medium text-foreground/82 dark:border-white/10 dark:bg-white/[0.04]"
        >
          {profileTypeLabel}
        </Badge>
      </div>

      <p
        data-testid="agent-role-description"
        className="mt-3.5 min-h-[48px] line-clamp-2 text-center text-[14px] leading-6 text-foreground/68"
      >
        {roleDescription}
      </p>

      <Button
        data-testid="agent-start-chat-button"
        variant="outline"
        onClick={onStartChat}
        title={t('startChatWithAgent', { name: safeAgentName })}
        aria-label={t('startChatWithAgent', { name: safeAgentName })}
        className={cn('pointer-events-none mt-auto', actionButtonClasses)}
      >
        <MessageCircle className="mr-2 h-4 w-4" />
        {t('startChat')}
      </Button>

      <Button
        data-testid="agent-open-settings-button"
        variant="outline"
        onClick={onOpenSettings}
        title={t('settings')}
        aria-label={t('settings')}
        className={cn('pointer-events-none mt-2', actionButtonClasses)}
      >
        <Settings2 className="mr-2 h-4 w-4" />
        {t('settings')}
      </Button>
    </div>
  );
}

function AgentCard({
  agent,
  profileTypeLabel,
  roleDescription,
  onStartChat,
  onOpenSettings,
  onDelete,
}: {
  agent: AgentSummary;
  profileTypeLabel: string;
  roleDescription: string;
  onStartChat: () => void;
  onOpenSettings: () => void;
  onDelete: () => void;
}) {
  return (
    <AgentOverviewCard
      agent={agent}
      profileTypeLabel={profileTypeLabel}
      roleDescription={roleDescription}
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

type LegacyChannelItem = {
  key: string;
  type: ChannelType;
  channelName: string;
  channelInfo: string;
};

function buildLegacyChannelItems(
  agent: AgentSummary,
  channelTypes: string[],
  channelOwners: Record<string, string>,
  channelAccountOwners: Record<string, string>,
): LegacyChannelItem[] {
  const items = new Map<string, LegacyChannelItem>();
  const safeChannelOwners = channelOwners || {};
  const safeChannelAccountOwners = channelAccountOwners || {};
  const addItem = (channelType: string, channelInfo: string) => {
    const normalizedType = channelType.trim();
    if (!normalizedType) return;
    const key = `${normalizedType}:${channelInfo}`;
    const type = normalizedType as ChannelType;
    items.set(key, {
      key,
      type,
      channelName: CHANNEL_NAMES[type] || normalizedType,
      channelInfo,
    });
  };

  for (const channelType of channelTypes) {
    addItem(channelType, channelType);
  }

  for (const [channelType, ownerAgentId] of Object.entries(safeChannelOwners)) {
    if (ownerAgentId === agent.id) {
      addItem(channelType, channelType);
    }
  }

  for (const [accountKey, ownerAgentId] of Object.entries(safeChannelAccountOwners)) {
    if (ownerAgentId !== agent.id) continue;
    const [channelType, accountId] = accountKey.split(':');
    addItem(channelType || accountKey, accountId ? `${channelType}:${accountId}` : accountKey);
  }

  return Array.from(items.values());
}

function ChannelLogo({ type }: { type: ChannelType }) {
  switch (type) {
    case 'telegram':
      return <img src={telegramIcon} alt="Telegram" className="h-[20px] w-[20px] dark:invert" />;
    case 'discord':
      return <img src={discordIcon} alt="Discord" className="h-[20px] w-[20px] dark:invert" />;
    case 'whatsapp':
      return <img src={whatsappIcon} alt="WhatsApp" className="h-[20px] w-[20px] dark:invert" />;
    case 'wechat':
      return <img src={wechatIcon} alt="WeChat" className="h-[20px] w-[20px] dark:invert" />;
    case 'dingtalk':
      return <img src={dingtalkIcon} alt="DingTalk" className="h-[20px] w-[20px] dark:invert" />;
    case 'feishu':
      return <img src={feishuIcon} alt="Feishu" className="h-[20px] w-[20px] dark:invert" />;
    case 'wecom':
      return <img src={wecomIcon} alt="WeCom" className="h-[20px] w-[20px] dark:invert" />;
    case 'qqbot':
      return <img src={qqIcon} alt="QQ" className="h-[20px] w-[20px] dark:invert" />;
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
  onOverviewExtraSaved,
  onClose,
}: {
  agent: AgentSummary;
  onOverviewExtraSaved: (overviewExtra: AgentOverviewExtra) => void;
  onClose: () => void;
}) {
  const translation = useTranslation('agents');
  const { t } = translation;
  const navigate = useNavigate();
  const { updateAgentDetails, defaultModelRef } = useAgentsStore();
  const channelOwners = useAgentsStore((state) => state.channelOwners);
  const channelAccountOwners = useAgentsStore((state) => state.channelAccountOwners);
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
  const initialModelValue = agent.modelSource === 'agent' && agent.modelRef ? agent.modelRef : DEFAULT_MODEL_OPTION_VALUE;
  const [name, setName] = useState(safeAgentName);
  const [setAsDefaultRole, setSetAsDefaultRole] = useState(agent.isDefault);
  const [selectedModelValue, setSelectedModelValue] = useState(initialModelValue);
  const [skillMode, setSkillMode] = useState<SkillMode>(initialSkillMode);
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>(safeSkillIds);
  const [skillQuery, setSkillQuery] = useState('');
  const [agentsMdContent, setAgentsMdContent] = useState('');
  const [overviewExtra, setOverviewExtra] = useState<AgentOverviewExtra>(EMPTY_AGENT_OVERVIEW_EXTRA);
  const [initialOverviewExtra, setInitialOverviewExtra] = useState<AgentOverviewExtra>(EMPTY_AGENT_OVERVIEW_EXTRA);
  const [agentSkillOptions, setAgentSkillOptions] = useState<SkillSnapshot[] | null>(null);
  const [agentSkillOptionsLoading, setAgentSkillOptionsLoading] = useState(false);
  const [agentSkillOptionsError, setAgentSkillOptionsError] = useState(false);
  const [sessionCount, setSessionCount] = useState<number | null>(null);
  const [recentSessions, setRecentSessions] = useState<AgentRecentSession[]>([]);
  const [savingDetails, setSavingDetails] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [showConflictConfirm, setShowConflictConfirm] = useState(false);

  useEffect(() => {
    setName(safeAgentName);
    setSetAsDefaultRole(agent.isDefault);
    setSelectedModelValue(initialModelValue);
    setSkillMode(initialSkillMode);
    setSelectedSkillIds(safeSkillIds);
    setSkillQuery('');
    setAgentsMdContent('');
    setOverviewExtra({ ...EMPTY_AGENT_OVERVIEW_EXTRA });
    setInitialOverviewExtra({ ...EMPTY_AGENT_OVERVIEW_EXTRA });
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
    let cancelled = false;
    void hostApiFetch<AgentPromptFileResponse>(
      `/api/agents/${encodeURIComponent(agent.id)}/prompt-files/AGENTS.md`,
    )
      .then((file) => {
        if (cancelled) return;
        const content = toSafeText(file.content);
        const parsed = parseAgentOverviewExtra(content);
        setAgentsMdContent(content);
        setOverviewExtra(parsed);
        setInitialOverviewExtra(parsed);
      })
      .catch(() => {
        if (!cancelled) {
          setAgentsMdContent('');
          setOverviewExtra({ ...EMPTY_AGENT_OVERVIEW_EXTRA });
          setInitialOverviewExtra({ ...EMPTY_AGENT_OVERVIEW_EXTRA });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [agent.id]);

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

  useEffect(() => {
    let cancelled = false;
    setSessionCount(null);
    setRecentSessions([]);
    void hostApiFetch<AgentSessionsListResponse>('/api/sessions/list')
      .then((result) => {
        if (cancelled) return;
        const prefix = `agent:${agent.id}:`;
        const matchingSessions = (Array.isArray(result.sessions) ? result.sessions : [])
          .map((session) => {
            const key = toSafeText(session.key);
            const parsedUpdatedAt = typeof session.updatedAt === 'number'
              ? session.updatedAt
              : (typeof session.updatedAt === 'string' ? Number(new Date(session.updatedAt)) : null);
            const updatedAt = parsedUpdatedAt && Number.isFinite(parsedUpdatedAt) ? parsedUpdatedAt : null;
            const fallbackLabel = key.split(':').slice(2).join(':') || key;
            return {
              key,
              label: toSafeText(session.label) || toSafeText(session.title) || fallbackLabel,
              preview: toSafeText(session.preview) || null,
              updatedAt,
              model: toSafeText(session.model) || null,
              status: inferSessionStatus(updatedAt),
            };
          })
          .filter((session) => Boolean(session.key) && session.key.startsWith(prefix))
          .sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));
        setSessionCount(matchingSessions.length);
        setRecentSessions(matchingSessions.slice(0, 6));
      })
      .catch(() => {
        if (!cancelled) {
          setSessionCount(null);
          setRecentSessions([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [agent.id]);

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
  const normalizedSkillQuery = skillQuery.trim().toLowerCase();
  const filteredSkills = assignableSkills.filter((skill) => {
    if (!normalizedSkillQuery) return true;
    return [skill.name, skill.description, skill.id]
      .map((value) => toSafeText(value).toLowerCase())
      .join(' ')
      .includes(normalizedSkillQuery);
  });
  const skillRuntimeStatusText = !isGatewayRunning
    ? t('settingsDialog.runtimePending')
    : agentSkillOptionsLoading
      ? t('settingsDialog.skillsLoading')
      : agentSkillOptionsError
        ? t('settingsDialog.skillsUnavailable')
        : null;
  const skillSummaryText = skillMode === 'default' ? t('settingsDialog.skillsGlobal') : String(selectedSkillIds.length);
  const skillSummaryDetail = skillMode === 'default'
    ? t('settingsDialog.skillsModes.default.description')
    : selectedSkillDetails.map((skill) => skill.name).slice(0, 2).join('、') || t('none');
  const skillCountSummaryText = skillMode === 'default'
    ? t('settingsDialog.skillCountGlobal')
    : t('settingsDialog.skillCountSummary', { count: selectedSkillIds.length });
  const assignedChannelItems = useMemo(
    () => buildLegacyChannelItems(agent, safeChannelTypes, channelOwners, channelAccountOwners),
    [agent, channelAccountOwners, channelOwners, safeChannelTypes],
  );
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
  const hasConfigChanges = hasNameChanges || hasDefaultChanges || hasModelChanges || hasSkillsChanges;
  const hasOverviewExtraChanges = !agentOverviewExtraEquals(overviewExtra, initialOverviewExtra);
  const hasPendingChanges = hasConfigChanges || hasOverviewExtraChanges;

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
    setSkillMode(initialSkillMode);
    setSelectedSkillIds(safeSkillIds);
    setOverviewExtra(initialOverviewExtra);
    onClose();
  };

  const handleToggleSkill = (skillId: string) => {
    if (skillMode !== 'custom') {
      setSkillMode('custom');
    }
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
      if (hasOverviewExtraChanges) {
        const nextAgentsMdContent = replaceAgentOverviewExtra(agentsMdContent, overviewExtra);
        await hostApiFetch<AgentPromptFileResponse>(
          `/api/agents/${encodeURIComponent(agent.id)}/prompt-files/AGENTS.md`,
          {
            method: 'PUT',
            body: JSON.stringify({ content: nextAgentsMdContent }),
          },
        );
        setAgentsMdContent(nextAgentsMdContent);
        setInitialOverviewExtra(overviewExtra);
        onOverviewExtraSaved(overviewExtra);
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
  const profileOptions = useMemo(() => [
    { value: 'specialist', label: t('settingsDialog.profileTypes.specialist') },
    { value: 'executor', label: t('settingsDialog.profileTypes.executor') },
    { value: 'coordinator', label: t('settingsDialog.profileTypes.coordinator') },
  ], [t]);
  const legacyWorkflow = useMemo(() => getLegacyWorkflowDisplay(agent), [agent]);
  const selectedModelDisplay = formatModelRef(selectedModelRef || defaultModelRef, t('none'));
  const channelSummary = assignedChannelItems.map((item) => `${item.channelName} · ${item.channelInfo}`);
  const sessionCountText = sessionCount === null ? '-' : String(sessionCount);
  const footerStatusText = hasPendingChanges
    ? t('settingsDialog.pendingChanges')
    : t('settingsDialog.savedHint');

  return (
    <div className={modalOverlayClasses}>
      <Card
        data-testid="agent-detail-dialog"
        className={cn(
          modalCardClasses,
          pageDialogCardClasses,
          'max-h-[84vh] max-w-5xl rounded-2xl text-[#223047] shadow-2xl dark:text-foreground',
        )}
      >
        <CardHeader data-testid="agent-detail-header" className="flex shrink-0 flex-row items-start justify-between pb-2">
          <div>
            <CardTitle className="text-2xl font-serif font-normal tracking-tight">
              {t('settingsDialog.title', { name: safeAgentName })}
            </CardTitle>
            <CardDescription className="mt-1 text-[15px] text-foreground/70">
              {t('settingsDialog.description')}
            </CardDescription>
          </div>
          <Button
            data-testid="agent-settings-close-button"
            variant="ghost"
            size="icon"
            onClick={handleRequestClose}
            className="-mr-2 -mt-2 h-8 w-8 rounded-full text-muted-foreground hover:bg-black/5 hover:text-foreground dark:hover:bg-white/5"
            aria-label={t('settingsDialog.close')}
          >
            <X className="h-4 w-4" />
          </Button>
        </CardHeader>

        <CardContent data-testid="agent-detail-body" className="min-h-0 flex-1 overflow-y-auto p-6 pt-4">
          <div data-testid="agent-detail-content" className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_292px]">
            <div className="min-w-0 space-y-6">
            {!isGatewayRunning ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] leading-5 text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-100">
                {t('settingsDialog.runtimePending')}
              </div>
            ) : null}

              <div className="space-y-2.5">
                <Label htmlFor="agent-settings-name" className={labelClasses}>{t('settingsDialog.nameLabel')}</Label>
                <Input
                  id="agent-settings-name"
                  data-testid="agent-name-input"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className={inputClasses}
                />
              </div>

              <Tabs defaultValue="overview" className="space-y-4">
                <TabsList className="h-auto rounded-2xl bg-black/[0.04] p-1 dark:bg-white/[0.08]">
                  <TabsTrigger value="overview" className="rounded-xl px-4 py-2">{t('settingsDialog.tabs.overview')}</TabsTrigger>
                  <TabsTrigger value="skills" className="rounded-xl px-4 py-2">{t('settingsDialog.tabs.skills')}</TabsTrigger>
                  <TabsTrigger value="workflow" className="rounded-xl px-4 py-2">{t('settingsDialog.tabs.workflow')}</TabsTrigger>
                  <TabsTrigger value="runtime" className="rounded-xl px-4 py-2">{t('settingsDialog.tabs.runtime')}</TabsTrigger>
                  <TabsTrigger value="channels" className="rounded-xl px-4 py-2">{t('settingsDialog.tabs.channels')}</TabsTrigger>
                </TabsList>

                <TabsContent value="overview" className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-1 rounded-2xl border border-transparent bg-black/5 p-4 dark:bg-white/5">
                      <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground/80">
                        {t('settingsDialog.agentIdLabel')}
                      </p>
                      <p className="font-mono text-[13px] text-foreground">{agent.id}</p>
                    </div>
                    <div className="space-y-2 rounded-2xl border border-transparent bg-black/5 p-4 dark:bg-white/5">
                      <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground/80">
                        {t('settingsDialog.modelLabel')}
                      </p>
                      <SearchableSelect
                        data-testid="agent-model-select"
                        value={selectedModelValue}
                        options={modelOptions}
                        onValueChange={(value) => setSelectedModelValue(value || DEFAULT_MODEL_OPTION_VALUE)}
                        placeholder={t('settingsDialog.modelProviderPlaceholder')}
                        searchPlaceholder={t('settingsDialog.modelSearchPlaceholder')}
                        emptyText={t('settingsDialog.modelProviderEmpty')}
                        hideScrollbar
                        dropdownMinWidth={0}
                        triggerClassName="h-8 rounded-none border-transparent bg-transparent px-0 text-[13px] font-medium text-[#223047] shadow-none hover:bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 dark:border-transparent dark:bg-transparent dark:text-foreground dark:hover:bg-transparent"
                      />
                      {modelHelperText ? (
                        <p className="text-[12px] text-muted-foreground">{modelHelperText}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-3">
                    <div className="rounded-2xl bg-black/5 p-4 dark:bg-white/5">
                      <p className="text-[12px] text-muted-foreground">{t('settingsDialog.overview.skills')}</p>
                      <p className="mt-2 text-2xl font-semibold text-foreground">{skillSummaryText}</p>
                      <p className="mt-1 line-clamp-1 text-[12px] text-muted-foreground">
                        {skillSummaryDetail}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-black/5 p-4 dark:bg-white/5">
                      <p className="text-[12px] text-muted-foreground">{t('settingsDialog.overview.channels')}</p>
                      <p className="mt-2 text-2xl font-semibold text-foreground">{assignedChannelItems.length}</p>
                      <p className="mt-1 line-clamp-1 text-[12px] text-muted-foreground">
                        {channelSummary.slice(0, 2).join('、') || t('none')}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-black/5 p-4 dark:bg-white/5">
                      <p className="text-[12px] text-muted-foreground">{t('settingsDialog.sessionCount')}</p>
                      <p className="mt-2 text-2xl font-semibold text-foreground">{sessionCountText}</p>
                      <p className="mt-1 text-[12px] text-muted-foreground">{selectedModelDisplay}</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-5 rounded-2xl bg-black/5 p-4 dark:bg-white/5" aria-labelledby="agent-default-title">
                    <SectionTitle id="agent-default-title" title={t('settingsDialog.defaultShortTitle')} />
                    <Switch
                      data-testid="agent-default-switch"
                      checked={setAsDefaultRole}
                      disabled={agent.isDefault}
                      onCheckedChange={setSetAsDefaultRole}
                      aria-label={t('settingsDialog.setAsDefaultRole')}
                    />
                  </div>

                  <div className="space-y-4">
                    <div>
                      <h3 className="text-xl font-serif font-normal tracking-tight text-foreground">{t('settingsDialog.overviewExtraTitle')}</h3>
                      <p className="mt-1 text-[14px] text-foreground/70">{t('settingsDialog.overviewExtraDescription')}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p id="agent-profile-type-label" className={labelClasses}>{t('settingsDialog.profileTypeLabel')}</p>
                      <div
                        className="flex shrink-0 flex-wrap items-center justify-end gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.06]"
                        role="radiogroup"
                        aria-labelledby="agent-profile-type-label"
                      >
                        {profileOptions.map((option) => (
                          <label
                            key={option.value}
                            className={cn(
                              'flex h-8 cursor-pointer items-center rounded-lg px-3 text-[12px] font-medium text-slate-500 transition-colors',
                              (overviewExtra.profileType || 'specialist') === option.value && 'bg-white text-slate-900 shadow-sm dark:bg-white/[0.12] dark:text-white',
                            )}
                          >
                            <input
                              type="radio"
                              name="agent-profile-type"
                              value={option.value}
                              checked={(overviewExtra.profileType || 'specialist') === option.value}
                              onChange={() => setOverviewExtra((current) => ({ ...current, profileType: option.value }))}
                              className="sr-only"
                            />
                            {option.label}
                          </label>
                        ))}
                      </div>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-2.5">
                        <Label htmlFor="agent-objective" className={labelClasses}>{t('settingsDialog.objectiveLabel')}</Label>
                        <textarea
                          id="agent-objective"
                          value={overviewExtra.objective}
                          onChange={(event) => setOverviewExtra((current) => ({ ...current, objective: event.target.value }))}
                          placeholder={t('settingsDialog.objectivePlaceholder')}
                          className="min-h-28 w-full rounded-2xl border border-black/10 bg-background px-4 py-3 text-[14px] outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 dark:border-white/10 dark:bg-muted"
                        />
                      </div>
                      <div className="space-y-2.5">
                        <Label htmlFor="agent-output-contract" className={labelClasses}>{t('settingsDialog.outputContractLabel')}</Label>
                        <textarea
                          id="agent-output-contract"
                          value={overviewExtra.outputContract}
                          onChange={(event) => setOverviewExtra((current) => ({ ...current, outputContract: event.target.value }))}
                          placeholder={t('settingsDialog.outputContractPlaceholder')}
                          className="min-h-28 w-full rounded-2xl border border-black/10 bg-background px-4 py-3 text-[14px] outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 dark:border-white/10 dark:bg-muted"
                        />
                      </div>
                    </div>
                    <div className="space-y-2.5">
                      <Label htmlFor="agent-description" className={labelClasses}>{t('settingsDialog.descriptionLabel')}</Label>
                      <textarea
                        id="agent-description"
                        value={overviewExtra.description}
                        onChange={(event) => setOverviewExtra((current) => ({ ...current, description: event.target.value }))}
                        placeholder={t('settingsDialog.descriptionPlaceholder')}
                        className="min-h-28 w-full rounded-2xl border border-black/10 bg-background px-4 py-3 text-[14px] outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 dark:border-white/10 dark:bg-muted"
                      />
                    </div>
                    <div className="space-y-2.5">
                      <Label htmlFor="agent-boundaries" className={labelClasses}>{t('settingsDialog.boundariesLabel')}</Label>
                      <textarea
                        id="agent-boundaries"
                        value={overviewExtra.boundaries}
                        onChange={(event) => setOverviewExtra((current) => ({ ...current, boundaries: event.target.value }))}
                        placeholder={t('settingsDialog.boundariesPlaceholder')}
                        className="min-h-28 w-full rounded-2xl border border-black/10 bg-background px-4 py-3 text-[14px] outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 dark:border-white/10 dark:bg-muted"
                      />
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="skills" className="space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-xl font-serif font-normal tracking-tight text-foreground">{t('settingsDialog.skillsTitle')}</h3>
                      <p className="mt-1 text-[14px] text-foreground/70">{t('settingsDialog.skillsDescription')}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.06]" aria-label={t('settingsDialog.skillsModeLabel')}>
                        {(['default', 'custom'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setSkillMode(mode)}
                            className={cn(
                              'h-8 rounded-lg px-3 text-[12px] font-medium text-slate-500 transition-colors',
                              skillMode === mode && 'bg-white text-slate-900 shadow-sm dark:bg-white/[0.12] dark:text-white',
                            )}
                          >
                            {t(`settingsDialog.skillsModes.${mode}.label`)}
                          </button>
                        ))}
                      </div>
                      <Badge variant="secondary" className="rounded-full px-3 py-1">
                        {skillCountSummaryText}
                      </Badge>
                    </div>
                  </div>
                  {skillMode === 'default' ? (
                    <div className="rounded-2xl bg-black/5 p-4 text-[13px] leading-5 text-[#64748b] dark:bg-white/5">
                      {t('settingsDialog.skillsModes.default.description')}
                    </div>
                  ) : (
                    <>
                      <div className="relative min-w-0">
                        <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          id="agent-skill-search"
                          data-testid="agent-skill-search-input"
                          value={skillQuery}
                          onChange={(event) => setSkillQuery(event.target.value)}
                          placeholder={t('settingsDialog.skillsSearchPlaceholder')}
                          className={cn(pagePrimaryInputClasses, 'border-[#d6deea] bg-white pl-10 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 dark:border-white/12 dark:bg-transparent')}
                        />
                      </div>
                      {skillRuntimeStatusText ? (
                        <div className="rounded-2xl bg-black/5 p-4 text-[13px] text-muted-foreground dark:bg-white/5">
                          {skillRuntimeStatusText}
                        </div>
                      ) : null}
                      <div className="grid gap-3">
                        {assignableSkills.length === 0 ? (
                          <div className="rounded-2xl border border-dashed border-black/10 bg-black/5 p-4 text-[13px] text-muted-foreground dark:border-white/10 dark:bg-white/5">
                            {t('settingsDialog.skillsEmptyReadonly')}
                          </div>
                        ) : filteredSkills.length === 0 ? (
                          <div className="rounded-2xl border border-dashed border-black/10 bg-black/5 p-4 text-[13px] text-muted-foreground dark:border-white/10 dark:bg-white/5">
                            {t('settingsDialog.skillsNoMatch')}
                          </div>
                        ) : (
                          <div data-testid="agent-skills-tags" className="flex flex-col gap-3">
                            {filteredSkills.map((skill) => {
                              const selected = isSkillSelected(skill, selectedSkillIds);
                              const globallyDisabled = !skill.enabled;
                              const canToggle = skill.enabled || selected;
                              return (
                                <div
                                  key={skill.id}
                                  data-testid={`agent-skill-list-item-${skill.id}`}
                                  className={cn(
                                    'group flex items-center justify-between rounded-2xl bg-white px-4 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[transform,box-shadow,background-color] hover:-translate-y-0.5 hover:shadow-[0_12px_24px_rgba(15,23,42,0.08)] dark:bg-white/[0.04] dark:shadow-none dark:hover:bg-white/[0.06]',
                                    globallyDisabled && 'bg-slate-100/80 shadow-none hover:translate-y-0 hover:bg-slate-100/80 hover:shadow-none dark:bg-white/[0.025] dark:hover:bg-white/[0.025]',
                                  )}
                                >
                                  <div className="flex min-w-0 flex-1 items-start gap-4 pr-4">
                                    <div className={cn(
                                      'flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-slate-50 text-2xl shadow-inner shadow-white/40 dark:bg-white/[0.05] dark:shadow-none',
                                      globallyDisabled && 'bg-slate-200 text-foreground/50 dark:bg-white/[0.04]',
                                    )}>
                                      {skill.icon || '-'}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <h3 className={cn('truncate text-[16px] font-semibold text-foreground', globallyDisabled && 'text-foreground/55')}>
                                          {skill.name}
                                        </h3>
                                        {selected && (
                                          <Badge variant="secondary" className="border-0 bg-primary/12 text-primary dark:text-primary-foreground">
                                            {t('settingsDialog.skillAssigned')}
                                          </Badge>
                                        )}
                                        {globallyDisabled && (
                                          <Badge variant="secondary" className="border-0 bg-slate-300/70 text-slate-700 dark:bg-white/10 dark:text-white/60">
                                            {t('settingsDialog.skillDisabled')}
                                          </Badge>
                                        )}
                                      </div>
                                      <p className={cn('mt-1 line-clamp-2 text-[14px] text-foreground/68', globallyDisabled && 'text-foreground/45')}>
                                        {skill.description || skill.id}
                                      </p>
                                      {globallyDisabled && selected && (
                                        <p className="mt-2 text-[12px] text-foreground/50">
                                          {t('settingsDialog.skillDisabledAssignedHint')}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex w-[128px] shrink-0 items-center justify-end gap-5">
                                    <span className="min-w-0 truncate font-mono text-[13px] text-foreground/60">v{skill.version || '1.0.0'}</span>
                                    <Switch
                                      checked={selected}
                                      disabled={!canToggle}
                                      onCheckedChange={() => handleToggleSkill(getSkillAssignmentValue(skill))}
                                      aria-label={t('settingsDialog.skillAssignToggleLabel', { skill: skill.name })}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </TabsContent>

                <TabsContent value="workflow" className="space-y-4">
                  <div>
                    <h3 className="text-xl font-serif font-normal tracking-tight text-foreground">{t('settingsDialog.workflowTitle')}</h3>
                    <p className="mt-1 text-[14px] text-foreground/70">{t('settingsDialog.workflowDescription')}</p>
                  </div>
                  <div className="grid gap-4 md:grid-cols-3">
                    <div className="rounded-2xl bg-black/5 p-4 dark:bg-white/5">
                      <p className="text-[12px] text-muted-foreground">{t('settingsDialog.workflowCards.stepCount')}</p>
                      <p className="mt-2 text-2xl font-semibold text-foreground">{legacyWorkflow.steps.length}</p>
                    </div>
                    <div className="rounded-2xl bg-black/5 p-4 dark:bg-white/5">
                      <p className="text-[12px] text-muted-foreground">{t('settingsDialog.workflowCards.triggerCount')}</p>
                      <p className="mt-2 text-2xl font-semibold text-foreground">{legacyWorkflow.triggerModes.length}</p>
                    </div>
                    <div className="rounded-2xl bg-black/5 p-4 dark:bg-white/5">
                      <p className="text-[12px] text-muted-foreground">{t('settingsDialog.workflowCards.mode')}</p>
                      <p className="mt-2 text-[14px] font-semibold text-foreground">{t('settingsDialog.workflowReadOnly')}</p>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <div>
                      <p className="text-[13px] font-medium text-foreground">{t('settingsDialog.workflowTemplatesTitle')}</p>
                      <p className="mt-1 text-[13px] text-muted-foreground">{t('settingsDialog.workflowTemplatesDescription')}</p>
                    </div>
                    <div className="grid gap-3 md:grid-cols-3">
                      {(['support', 'ops', 'research'] as const).map((template) => (
                        <div
                          key={template}
                          className="rounded-2xl border border-black/5 bg-white/70 p-4 text-left dark:border-white/10 dark:bg-white/[0.04]"
                        >
                          <p className="text-[14px] font-semibold text-foreground">{t(`settingsDialog.workflowTemplates.${template}.label`)}</p>
                          <p className="mt-1 text-[12px] text-muted-foreground">{t(`settingsDialog.workflowTemplates.${template}.description`)}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-3">
                    <div>
                      <p className="text-[13px] font-medium text-foreground">{t('settingsDialog.workflowStepsTitle')}</p>
                      <p className="mt-1 text-[13px] text-muted-foreground">{t('settingsDialog.workflowReadOnlyHint')}</p>
                    </div>
                    {legacyWorkflow.steps.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-black/10 bg-black/5 p-4 text-[13px] leading-5 text-muted-foreground dark:border-white/10 dark:bg-white/5">
                        {legacyWorkflow.rawWorkflow || t('settingsDialog.workflowUnavailable')}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {legacyWorkflow.steps.map((step, index) => (
                          <div
                            key={`${step.key}-${index}`}
                            className="flex items-start gap-3 rounded-2xl border border-black/5 bg-white/70 p-4 dark:border-white/10 dark:bg-white/[0.04]"
                          >
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/5 text-[13px] font-semibold text-foreground dark:bg-white/[0.08]">
                              {index + 1}
                            </div>
                            <div className="min-w-0 flex-1 space-y-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="secondary" className="rounded-full px-2.5 py-0.5 text-[11px]">
                                  {step.type}
                                </Badge>
                                <p className="min-w-0 truncate text-[14px] font-semibold text-foreground">{step.title}</p>
                              </div>
                              <div className="grid gap-3 md:grid-cols-2">
                                {[
                                  ['workflowStepTargetLabel', step.target],
                                  ['workflowStepModelRefLabel', step.modelRef],
                                  ['workflowInputSpecLabel', step.inputSpec],
                                  ['workflowOutputSpecLabel', step.outputSpec],
                                  ['workflowFailureModeLabel', step.onFailure],
                                  ['workflowCodeLabel', step.code],
                                ].map(([labelKey, value]) => value ? (
                                  <div key={labelKey} className="rounded-xl bg-black/[0.03] p-3 dark:bg-white/[0.04]">
                                    <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground/80">
                                      {t(`settingsDialog.${labelKey}`)}
                                    </p>
                                    <p className="mt-1 break-words text-[12px] text-foreground/75">{value}</p>
                                  </div>
                                ) : null)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  {legacyWorkflow.triggerModes.length > 0 ? (
                    <div className="space-y-3">
                      <p className="text-[13px] font-medium text-foreground">{t('settingsDialog.workflowTriggersTitle')}</p>
                      <div className="flex flex-wrap gap-2">
                        {legacyWorkflow.triggerModes.map((mode) => (
                          <Badge key={mode} variant="secondary" className="rounded-full px-3 py-1">
                            {mode}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </TabsContent>

                <TabsContent value="runtime" className="space-y-4">
                  <div>
                    <h3 className="text-xl font-serif font-normal tracking-tight text-foreground">{t('settingsDialog.runtimeTitle')}</h3>
                    <p className="mt-1 text-[14px] text-foreground/70">{t('settingsDialog.runtimeDescription')}</p>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-2xl bg-black/5 p-4 dark:bg-white/5">
                      <p className="text-[12px] text-muted-foreground">{t('settingsDialog.sessionCount')}</p>
                      <p className="mt-2 text-2xl font-semibold text-foreground">{sessionCountText}</p>
                    </div>
                    <div className="rounded-2xl bg-black/5 p-4 dark:bg-white/5">
                      <p className="text-[12px] text-muted-foreground">{t('settingsDialog.modelLabel')}</p>
                      <p className="mt-2 text-[14px] font-semibold text-foreground">{selectedModelDisplay}</p>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <div>
                      <p className="text-[13px] font-medium text-foreground">{t('settingsDialog.runtimeRecentTitle')}</p>
                      <p className="mt-1 text-[13px] text-muted-foreground">{t('settingsDialog.runtimeRecentDescription')}</p>
                    </div>
                    {recentSessions.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-black/10 bg-black/5 p-4 text-[13px] text-muted-foreground dark:border-white/10 dark:bg-white/5">
                        {t('settingsDialog.runtimeRecentEmpty')}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {recentSessions.map((session) => (
                          <div
                            key={session.key}
                            className="rounded-2xl border border-black/5 bg-white/70 p-4 dark:border-white/10 dark:bg-white/[0.04]"
                          >
                            <div className="flex items-start justify-between gap-4">
                              <div className="min-w-0">
                                <p className="truncate text-[14px] font-semibold text-foreground">{session.label}</p>
                                <p className="mt-1 line-clamp-2 text-[12px] text-foreground/70">
                                  {session.preview || session.key}
                                </p>
                              </div>
                              <Badge
                                variant="secondary"
                                className={cn(
                                  'rounded-full px-2.5 py-0.5 text-[11px]',
                                  session.status === 'active'
                                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-black/5 text-foreground/70 dark:bg-white/[0.08]',
                                )}
                              >
                                {t(`settingsDialog.runtimeStatuses.${session.status}`)}
                              </Badge>
                            </div>
                            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-[12px] text-muted-foreground">
                              <span>{t('settingsDialog.runtimeRecentFields.time')}: {formatSessionTime(session.updatedAt, '-')}</span>
                              <span>{t('settingsDialog.runtimeRecentFields.model')}: {formatModelRef(session.model, '-')}</span>
                            </div>
                            <div className="mt-4 flex justify-end">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  useChatStore.getState().switchSession(session.key);
                                  navigate('/');
                                }}
                                className="rounded-full"
                              >
                                {t('settingsDialog.runtimeOpenSession')}
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </TabsContent>

                <TabsContent value="channels" className="space-y-4">
                  <div>
                    <h3 className="text-xl font-serif font-normal tracking-tight text-foreground">{t('settingsDialog.channelsTitle')}</h3>
                    <p className="mt-1 text-[14px] text-foreground/70">{t('settingsDialog.channelsDescription')}</p>
                  </div>
                  {assignedChannelItems.length > 0 ? (
                    <List>
                      {assignedChannelItems.map((item) => (
                        <ListItem key={item.key} className="items-center">
                          <ListItemLeading>
                            <ChannelLogo type={item.type} />
                          </ListItemLeading>
                          <ListItemContent>
                            <ListItemTitle>{item.channelName}</ListItemTitle>
                            <ListItemDescription className="line-clamp-1">
                              {item.channelInfo}
                            </ListItemDescription>
                          </ListItemContent>
                        </ListItem>
                      ))}
                    </List>
                  ) : (
                    <List>
                      <ListEmpty>{t('settingsDialog.channelsEmpty')}</ListEmpty>
                    </List>
                  )}
                </TabsContent>
              </Tabs>
            </div>

            <div className="w-[292px] shrink-0 space-y-4">
              <div className="rounded-3xl border border-black/5 bg-white/70 p-5 shadow-sm dark:border-white/10 dark:bg-white/[0.04]">
                <p className="text-[12px] uppercase tracking-[0.08em] text-muted-foreground">{t('settingsDialog.rightRailTitle')}</p>
                <div className="mt-4 space-y-4">
                  <div>
                    <p className="text-[12px] text-muted-foreground">{t('settingsDialog.modelLabel')}</p>
                    <p className="mt-1 break-all text-[14px] font-semibold text-foreground">{selectedModelDisplay}</p>
                  </div>
                  <div>
                    <p className="text-[12px] text-muted-foreground">{t('settingsDialog.overview.skills')}</p>
                    <p className="mt-1 text-[14px] font-semibold text-foreground">{skillSummaryText}</p>
                  </div>
                  <div>
                    <p className="text-[12px] text-muted-foreground">{t('settingsDialog.overview.channels')}</p>
                    <p className="mt-1 line-clamp-3 text-[14px] font-semibold text-foreground">{channelSummary.join('、') || t('none')}</p>
                  </div>
                  <div>
                    <p className="text-[12px] text-muted-foreground">{t('settingsDialog.sessionCount')}</p>
                    <p className="mt-1 text-[14px] font-semibold text-foreground">{sessionCountText}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
        <CardFooter data-testid="agent-detail-footer" className="shrink-0 border-t border-[#e8edf5]/60 bg-background/95 px-10 py-4 dark:border-white/10 dark:bg-card/95">
          <div className="flex w-full items-center justify-between gap-3">
            <p className="text-[13px] text-foreground/60">{footerStatusText}</p>
            <div className="flex items-center gap-2">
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
