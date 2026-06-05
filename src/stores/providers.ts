/**
 * Provider State Store
 * Manages AI provider configurations
 */
import { create } from 'zustand';
import type {
  ProviderAccount,
  ProviderConfig,
  ProviderVendorInfo,
  ProviderWithKeyInfo,
} from '@/lib/providers';
import { hostApiFetch } from '@/lib/host-api';
import { confirmGatewayImpact } from '@/lib/gateway-impact-confirm';
import {
  fetchProviderSnapshot,
} from '@/lib/provider-accounts';
import { guardGatewayTransitioning } from './gateway';

// Re-export types for consumers that imported from here
export type {
  ProviderAccount,
  ProviderConfig,
  ProviderVendorInfo,
  ProviderWithKeyInfo,
} from '@/lib/providers';
export type { ProviderSnapshot } from '@/lib/provider-accounts';

let refreshProviderSnapshotInFlight: Promise<void> | null = null;

type ProviderMutationOptions = {
  skipImpactConfirm?: boolean;
  skipGatewayRefresh?: boolean;
};

async function confirmProviderGatewayImpact(
  mode: 'refresh' | 'restart',
  options?: ProviderMutationOptions,
): Promise<boolean> {
  if (options?.skipImpactConfirm) {
    return true;
  }
  return await confirmGatewayImpact({
    mode,
    willApplyChanges: true,
  });
}

function shouldDeferProviderMutation(options?: ProviderMutationOptions): boolean {
  return options?.skipGatewayRefresh ? false : guardGatewayTransitioning();
}

interface ProviderState {
  statuses: ProviderWithKeyInfo[];
  accounts: ProviderAccount[];
  vendors: ProviderVendorInfo[];
  defaultAccountId: string | null;
  loading: boolean;
  error: string | null;

  // Actions
  init: () => Promise<void>;
  refreshProviderSnapshot: () => Promise<void>;
  createAccount: (account: ProviderAccount, apiKey?: string, options?: ProviderMutationOptions) => Promise<boolean>;
  removeAccount: (accountId: string, options?: ProviderMutationOptions) => Promise<boolean>;
  validateAccountApiKey: (
    accountId: string,
    apiKey: string,
    options?: { baseUrl?: string; apiProtocol?: ProviderAccount['apiProtocol'] }
  ) => Promise<{ valid: boolean; error?: string }>;
  getAccountApiKey: (accountId: string) => Promise<string | null>;

  // Legacy compatibility aliases
  fetchProviders: () => Promise<void>;
  addProvider: (
    config: Omit<ProviderConfig, 'createdAt' | 'updatedAt'>,
    apiKey?: string,
    options?: ProviderMutationOptions
  ) => Promise<boolean>;
  addAccount: (account: ProviderAccount, apiKey?: string, options?: ProviderMutationOptions) => Promise<boolean>;
  updateProvider: (
    providerId: string,
    updates: Partial<ProviderConfig>,
    apiKey?: string,
    options?: ProviderMutationOptions
  ) => Promise<boolean>;
  updateAccount: (
    accountId: string,
    updates: Partial<ProviderAccount>,
    apiKey?: string,
    options?: ProviderMutationOptions
  ) => Promise<boolean>;
  deleteProvider: (providerId: string, options?: ProviderMutationOptions) => Promise<boolean>;
  deleteAccount: (accountId: string, options?: ProviderMutationOptions) => Promise<boolean>;
  setApiKey: (providerId: string, apiKey: string, options?: ProviderMutationOptions) => Promise<boolean>;
  updateProviderWithKey: (
    providerId: string,
    updates: Partial<ProviderConfig>,
    apiKey?: string,
    options?: ProviderMutationOptions
  ) => Promise<boolean>;
  deleteApiKey: (providerId: string) => Promise<void>;
  setDefaultProvider: (providerId: string, options?: ProviderMutationOptions) => Promise<boolean>;
  setDefaultAccount: (accountId: string, options?: ProviderMutationOptions) => Promise<boolean>;
  validateApiKey: (
    providerId: string,
    apiKey: string,
    options?: { baseUrl?: string; apiProtocol?: ProviderAccount['apiProtocol'] }
  ) => Promise<{ valid: boolean; error?: string }>;
  getApiKey: (providerId: string) => Promise<string | null>;
}

export const useProviderStore = create<ProviderState>((set, get) => ({
  statuses: [],
  accounts: [],
  vendors: [],
  defaultAccountId: null,
  loading: false,
  error: null,

  init: async () => {
    await get().refreshProviderSnapshot();
  },

  refreshProviderSnapshot: async () => {
    if (refreshProviderSnapshotInFlight) {
      return refreshProviderSnapshotInFlight;
    }

    set({ loading: true, error: null });

    refreshProviderSnapshotInFlight = (async () => {
      try {
        const snapshot = await fetchProviderSnapshot();

        set({
          statuses: snapshot.statuses ?? [],
          accounts: snapshot.accounts ?? [],
          vendors: snapshot.vendors ?? [],
          defaultAccountId: snapshot.defaultAccountId ?? null,
          loading: false,
        });
      } catch (error) {
        set({ error: String(error), loading: false });
      } finally {
        refreshProviderSnapshotInFlight = null;
      }
    })();

    return refreshProviderSnapshotInFlight;
  },

  fetchProviders: async () => get().refreshProviderSnapshot(),

  addProvider: async (config, apiKey, options) => {
    if (shouldDeferProviderMutation(options)) return false;
    const confirmed = await confirmProviderGatewayImpact('refresh', options);
    if (!confirmed) {
      return false;
    }
    try {
      const fullConfig: ProviderConfig = {
        ...config,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const result = await hostApiFetch<{ success: boolean; error?: string }>('/api/provider-accounts', {
        method: 'POST',
        body: JSON.stringify({
          account: {
            id: fullConfig.id,
            vendorId: fullConfig.type,
            label: fullConfig.name,
            authMode: fullConfig.type === 'ollama' ? 'local' : 'api_key',
            baseUrl: fullConfig.baseUrl,
            apiProtocol: fullConfig.apiProtocol,
            headers: fullConfig.headers,
            model: fullConfig.model,
            fallbackModels: fullConfig.fallbackModels,
            fallbackAccountIds: fullConfig.fallbackProviderIds,
            enabled: fullConfig.enabled,
            isDefault: false,
            createdAt: fullConfig.createdAt,
            updatedAt: fullConfig.updatedAt,
          },
          apiKey,
        }),
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to save provider');
      }

      // Refresh the list
      await get().refreshProviderSnapshot();
      return true;
    } catch (error) {
      console.error('Failed to add provider:', error);
      throw error;
    }
  },

  createAccount: async (account, apiKey, options) => {
    if (shouldDeferProviderMutation(options)) return false;
    const confirmed = await confirmProviderGatewayImpact('refresh', options);
    if (!confirmed) {
      return false;
    }
    try {
      const result = await hostApiFetch<{ success: boolean; error?: string }>('/api/provider-accounts', {
        method: 'POST',
        body: JSON.stringify({
          account,
          apiKey,
          skipGatewayRefresh: options?.skipGatewayRefresh,
        }),
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to create provider account');
      }

      await get().refreshProviderSnapshot();
      return true;
    } catch (error) {
      console.error('Failed to add account:', error);
      throw error;
    }
  },

  addAccount: async (account, apiKey, options) => get().createAccount(account, apiKey, options),

  updateProvider: async (providerId, updates, apiKey, options) => {
    if (shouldDeferProviderMutation(options)) return false;
    const confirmed = await confirmProviderGatewayImpact('refresh', options);
    if (!confirmed) {
      return false;
    }
    try {
      const existing = get().statuses.find((p) => p.id === providerId);
      if (!existing) {
        throw new Error('Provider not found');
      }

      const { hasKey: _hasKey, keyMasked: _keyMasked, ...providerConfig } = existing;

      const updatedConfig: ProviderConfig = {
        ...providerConfig,
        ...updates,
        updatedAt: new Date().toISOString(),
      };

      const result = await hostApiFetch<{ success: boolean; error?: string }>(`/api/provider-accounts/${encodeURIComponent(providerId)}`, {
        method: 'PUT',
        body: JSON.stringify({
          updates: {
            label: updatedConfig.name,
            baseUrl: updatedConfig.baseUrl,
            apiProtocol: updatedConfig.apiProtocol,
            headers: updatedConfig.headers,
            model: updatedConfig.model,
            fallbackModels: updatedConfig.fallbackModels,
            fallbackAccountIds: updatedConfig.fallbackProviderIds,
            enabled: updatedConfig.enabled,
            updatedAt: updatedConfig.updatedAt,
          },
          apiKey,
        }),
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to update provider');
      }

      // Refresh the list
      await get().refreshProviderSnapshot();
      return true;
    } catch (error) {
      console.error('Failed to update provider:', error);
      throw error;
    }
  },

  updateAccount: async (accountId, updates, apiKey, options) => {
    if (shouldDeferProviderMutation(options)) return false;
    const confirmed = await confirmProviderGatewayImpact('refresh', options);
    if (!confirmed) {
      return false;
    }
    try {
      const result = await hostApiFetch<{ success: boolean; error?: string }>(`/api/provider-accounts/${encodeURIComponent(accountId)}`, {
        method: 'PUT',
        body: JSON.stringify({
          updates,
          apiKey,
          skipGatewayRefresh: options?.skipGatewayRefresh,
        }),
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to update provider account');
      }

      await get().refreshProviderSnapshot();
      return true;
    } catch (error) {
      console.error('Failed to update account:', error);
      throw error;
    }
  },

  deleteProvider: async (providerId, options) => {
    if (shouldDeferProviderMutation(options)) return false;
    const confirmed = await confirmProviderGatewayImpact('restart', options);
    if (!confirmed) {
      return false;
    }
    try {
      const result = await hostApiFetch<{ success: boolean; error?: string }>(`/api/provider-accounts/${encodeURIComponent(providerId)}`, {
        method: 'DELETE',
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to delete provider');
      }

      // Refresh the list
      await get().refreshProviderSnapshot();
      return true;
    } catch (error) {
      console.error('Failed to delete provider:', error);
      throw error;
    }
  },

  removeAccount: async (accountId, options) => {
    if (shouldDeferProviderMutation(options)) return false;
    const confirmed = await confirmProviderGatewayImpact('restart', options);
    if (!confirmed) {
      return false;
    }
    try {
      const query = options?.skipGatewayRefresh ? '?skipGatewayRefresh=1' : '';
      const result = await hostApiFetch<{ success: boolean; error?: string }>(`/api/provider-accounts/${encodeURIComponent(accountId)}${query}`, {
        method: 'DELETE',
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to delete provider account');
      }

      await get().refreshProviderSnapshot();
      return true;
    } catch (error) {
      console.error('Failed to delete account:', error);
      throw error;
    }
  },

  deleteAccount: async (accountId, options) => get().removeAccount(accountId, options),

  setApiKey: async (providerId, apiKey, options) => {
    if (shouldDeferProviderMutation(options)) return false;
    const confirmed = await confirmProviderGatewayImpact('refresh', options);
    if (!confirmed) {
      return false;
    }
    try {
      const result = await hostApiFetch<{ success: boolean; error?: string }>(`/api/provider-accounts/${encodeURIComponent(providerId)}`, {
        method: 'PUT',
        body: JSON.stringify({ updates: {}, apiKey }),
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to set API key');
      }

      // Refresh the list
      await get().refreshProviderSnapshot();
      return true;
    } catch (error) {
      console.error('Failed to set API key:', error);
      throw error;
    }
  },

  updateProviderWithKey: async (providerId, updates, apiKey, options) => {
    if (shouldDeferProviderMutation(options)) return false;
    const confirmed = await confirmProviderGatewayImpact('refresh', options);
    if (!confirmed) {
      return false;
    }
    try {
      const result = await hostApiFetch<{ success: boolean; error?: string }>(`/api/provider-accounts/${encodeURIComponent(providerId)}`, {
        method: 'PUT',
        body: JSON.stringify({
          updates: {
            label: updates.name,
            baseUrl: updates.baseUrl,
            apiProtocol: updates.apiProtocol,
            headers: updates.headers,
            model: updates.model,
            fallbackModels: updates.fallbackModels,
            fallbackAccountIds: updates.fallbackProviderIds,
            enabled: updates.enabled,
            updatedAt: updates.updatedAt,
          },
          apiKey,
        }),
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to update provider');
      }

      await get().refreshProviderSnapshot();
      return true;
    } catch (error) {
      console.error('Failed to update provider with key:', error);
      throw error;
    }
  },

  deleteApiKey: async (providerId) => {
    try {
      const result = await hostApiFetch<{ success: boolean; error?: string }>(
        `/api/provider-accounts/${encodeURIComponent(providerId)}?apiKeyOnly=1`,
        { method: 'DELETE' },
      );

      if (!result.success) {
        throw new Error(result.error || 'Failed to delete API key');
      }

      // Refresh the list
      await get().refreshProviderSnapshot();
    } catch (error) {
      console.error('Failed to delete API key:', error);
      throw error;
    }
  },

  setDefaultProvider: async (providerId, options) => {
    if (shouldDeferProviderMutation(options)) return false;
    const confirmed = await confirmProviderGatewayImpact('refresh', options);
    if (!confirmed) {
      return false;
    }
    try {
      const result = await hostApiFetch<{ success: boolean; error?: string }>('/api/provider-accounts/default', {
        method: 'PUT',
        body: JSON.stringify({ accountId: providerId }),
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to set default provider');
      }

      set({ defaultAccountId: providerId });
      return true;
    } catch (error) {
      console.error('Failed to set default provider:', error);
      throw error;
    }
  },

  setDefaultAccount: async (accountId, options) => {
    if (shouldDeferProviderMutation(options)) return false;
    const confirmed = await confirmProviderGatewayImpact('refresh', options);
    if (!confirmed) {
      return false;
    }
    try {
      const result = await hostApiFetch<{ success: boolean; error?: string }>('/api/provider-accounts/default', {
        method: 'PUT',
        body: JSON.stringify({
          accountId,
          skipGatewayRefresh: options?.skipGatewayRefresh,
        }),
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to set default provider account');
      }

      set({ defaultAccountId: accountId });
      return true;
    } catch (error) {
      console.error('Failed to set default account:', error);
      throw error;
    }
  },

  validateAccountApiKey: async (providerId, apiKey, options) => {
    try {
      const result = await hostApiFetch<{ valid: boolean; error?: string }>(`/api/provider-accounts/${encodeURIComponent(providerId)}/test`, {
        method: 'POST',
        body: JSON.stringify({
          apiKey,
          baseUrl: options?.baseUrl,
          apiProtocol: options?.apiProtocol,
        }),
      });
      return result;
    } catch (error) {
      return { valid: false, error: String(error) };
    }
  },

  validateApiKey: async (providerId, apiKey, options) => get().validateAccountApiKey(providerId, apiKey, options),

  getAccountApiKey: async (providerId) => {
    try {
      const result = await hostApiFetch<{ apiKey: string | null }>(`/api/provider-accounts/${encodeURIComponent(providerId)}/api-key`);
      return result.apiKey;
    } catch {
      return null;
    }
  },

  getApiKey: async (providerId) => get().getAccountApiKey(providerId),
}));
