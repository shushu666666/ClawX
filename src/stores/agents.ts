import { create } from 'zustand';
import { hostApiFetch } from '@/lib/host-api';
import type { ChannelType } from '@/types/channel';
import type { AgentIdentitySummary, AgentSummary, AgentsSnapshot } from '@/types/agent';
import { guardGatewayTransitioning } from './gateway';

interface AgentsState {
  agents: AgentSummary[];
  defaultAgentId: string;
  defaultModelRef: string | null;
  configuredChannelTypes: string[];
  channelOwners: Record<string, string>;
  channelAccountOwners: Record<string, string>;
  loading: boolean;
  error: string | null;
  fetchAgents: () => Promise<void>;
  createAgent: (
    name: string,
  ) => Promise<boolean>;
  updateAgent: (agentId: string, name: string) => Promise<boolean>;
  updateAgentModel: (
    agentId: string,
    modelRef: string | null,
    options?: {
      setAsDefault?: boolean;
    }
  ) => Promise<boolean>;
  updateAgentSkills: (
    agentId: string,
    skills: string[] | null,
  ) => Promise<boolean>;
  updateAgentDetails: (
    agentId: string,
    payload: {
      name?: string;
      identity?: AgentIdentitySummary | null;
      modelRef?: string | null;
      setAsDefault?: boolean;
      skills?: string[] | null;
    },
  ) => Promise<boolean>;
  deleteAgent: (
    agentId: string,
    options?: {
      skipImpactConfirm?: boolean;
    },
  ) => Promise<boolean>;
  assignChannel: (agentId: string, channelType: ChannelType) => Promise<boolean>;
  removeChannel: (agentId: string, channelType: ChannelType) => Promise<boolean>;
  clearError: () => void;
}

function applySnapshot(snapshot: AgentsSnapshot | undefined) {
  return snapshot ? {
    agents: snapshot.agents ?? [],
    defaultAgentId: snapshot.defaultAgentId ?? 'main',
    defaultModelRef: snapshot.defaultModelRef ?? null,
    configuredChannelTypes: snapshot.configuredChannelTypes ?? [],
    channelOwners: snapshot.channelOwners ?? {},
    channelAccountOwners: snapshot.channelAccountOwners ?? {},
  } : {};
}

export const useAgentsStore = create<AgentsState>((set) => ({
  agents: [],
  defaultAgentId: 'main',
  defaultModelRef: null,
  configuredChannelTypes: [],
  channelOwners: {},
  channelAccountOwners: {},
  loading: false,
  error: null,

  fetchAgents: async () => {
    set({ loading: true, error: null });
    try {
      const snapshot = await hostApiFetch<AgentsSnapshot & { success?: boolean }>('/api/agents');
      set({
        ...applySnapshot(snapshot),
        loading: false,
      });
    } catch (error) {
      set({ loading: false, error: String(error) });
    }
  },

  createAgent: async (name: string) => {
    if (guardGatewayTransitioning()) return false;
    set({ error: null });
    try {
      const snapshot = await hostApiFetch<AgentsSnapshot & { success?: boolean }>('/api/agents', {
        method: 'POST',
        body: JSON.stringify({
          name,
        }),
      });
      set(applySnapshot(snapshot));
      return true;
    } catch (error) {
      set({ error: String(error) });
      throw error;
    }
  },

  updateAgent: async (agentId: string, name: string) => {
    if (guardGatewayTransitioning()) return false;
    set({ error: null });
    try {
      const snapshot = await hostApiFetch<AgentsSnapshot & { success?: boolean }>(
        `/api/agents/${encodeURIComponent(agentId)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ name }),
        }
      );
      set(applySnapshot(snapshot));
      return true;
    } catch (error) {
      set({ error: String(error) });
      throw error;
    }
  },

  updateAgentModel: async (
    agentId: string,
    modelRef: string | null,
    options?: {
      setAsDefault?: boolean;
    },
  ) => {
    if (guardGatewayTransitioning()) return false;
    set({ error: null });
    try {
      const snapshot = await hostApiFetch<AgentsSnapshot & { success?: boolean }>(
        `/api/agents/${encodeURIComponent(agentId)}/model`,
        {
          method: 'PUT',
          body: JSON.stringify({
            modelRef,
            setAsDefault: options?.setAsDefault === true,
          }),
        }
      );
      set(applySnapshot(snapshot));
      return true;
    } catch (error) {
      set({ error: String(error) });
      throw error;
    }
  },

  updateAgentSkills: async (agentId: string, skills: string[] | null) => {
    if (guardGatewayTransitioning()) return false;
    set({ error: null });
    try {
      const snapshot = await hostApiFetch<AgentsSnapshot & { success?: boolean }>(
        `/api/agents/${encodeURIComponent(agentId)}/skills`,
        {
          method: 'PUT',
          body: JSON.stringify({ skills }),
        }
      );
      set(applySnapshot(snapshot));
      return true;
    } catch (error) {
      set({ error: String(error) });
      throw error;
    }
  },

  updateAgentDetails: async (agentId, payload) => {
    if (guardGatewayTransitioning()) return false;
    set({ error: null });
    try {
      const snapshot = await hostApiFetch<AgentsSnapshot & { success?: boolean }>(
        `/api/agents/${encodeURIComponent(agentId)}/details`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        },
      );
      set(applySnapshot(snapshot));
      return true;
    } catch (error) {
      set({ error: String(error) });
      throw error;
    }
  },

  deleteAgent: async (agentId: string, options?: { skipImpactConfirm?: boolean }) => {
    if (guardGatewayTransitioning()) return false;
    void options;
    set({ error: null });
    try {
      const snapshot = await hostApiFetch<AgentsSnapshot & { success?: boolean }>(
        `/api/agents/${encodeURIComponent(agentId)}`,
        { method: 'DELETE' }
      );
      set(applySnapshot(snapshot));
      return true;
    } catch (error) {
      set({ error: String(error) });
      throw error;
    }
  },

  assignChannel: async (agentId: string, channelType: ChannelType) => {
    if (guardGatewayTransitioning()) return false;
    set({ error: null });
    try {
      const snapshot = await hostApiFetch<AgentsSnapshot & { success?: boolean }>(
        `/api/agents/${encodeURIComponent(agentId)}/channels/${encodeURIComponent(channelType)}`,
        { method: 'PUT' }
      );
      set(applySnapshot(snapshot));
      return true;
    } catch (error) {
      set({ error: String(error) });
      throw error;
    }
  },

  removeChannel: async (agentId: string, channelType: ChannelType) => {
    if (guardGatewayTransitioning()) return false;
    set({ error: null });
    try {
      const snapshot = await hostApiFetch<AgentsSnapshot & { success?: boolean }>(
        `/api/agents/${encodeURIComponent(agentId)}/channels/${encodeURIComponent(channelType)}`,
        { method: 'DELETE' }
      );
      set(applySnapshot(snapshot));
      return true;
    } catch (error) {
      set({ error: String(error) });
      throw error;
    }
  },

  clearError: () => set({ error: null }),
}));
