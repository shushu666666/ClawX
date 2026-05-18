export interface AgentIdentitySummary {
  name?: string | null;
  emoji?: string | null;
  avatar?: string | null;
}

export type AgentModelSource = 'agent' | 'default';
export type AgentSkillsSource = 'agent' | 'default' | 'none';

export interface AgentSummary {
  id: string;
  name: string;
  isDefault: boolean;
  modelRef: string | null;
  modelSource: AgentModelSource;
  workspace: string;
  mainSessionKey: string;
  channelTypes: string[];
  skills: string[] | null;
  skillsSource: AgentSkillsSource;
  identity?: AgentIdentitySummary | null;
}

export interface AgentsSnapshot {
  agents: AgentSummary[];
  defaultAgentId: string;
  defaultModelRef?: string | null;
  configuredChannelTypes: string[];
  channelOwners: Record<string, string>;
  channelAccountOwners: Record<string, string>;
}
