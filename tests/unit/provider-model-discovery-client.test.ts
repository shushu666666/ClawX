import { describe, expect, it, vi } from 'vitest';

const hostApiFetchMock = vi.fn();

vi.mock('@/lib/host-api', () => ({
  hostApiFetch: (...args: unknown[]) => hostApiFetchMock(...args),
}));

import { loadRemoteProviderModels } from '@/lib/provider-model-discovery';

describe('renderer provider model discovery client', () => {
  it('loads remote models through Host API', async () => {
    hostApiFetchMock.mockResolvedValueOnce({
      success: true,
      models: [{ id: 'deepseek-chat', name: 'deepseek-chat' }],
    });

    const models = await loadRemoteProviderModels('ciyuantong', 'sk-test-key');

    expect(hostApiFetchMock).toHaveBeenCalledWith('/api/provider-vendors/ciyuantong/models', {
      method: 'POST',
      body: JSON.stringify({ apiKey: 'sk-test-key' }),
    });
    expect(models).toEqual([{ id: 'deepseek-chat', name: 'deepseek-chat' }]);
  });

  it('rejects invalid Host API response shapes', async () => {
    hostApiFetchMock.mockResolvedValueOnce({ success: true, models: [{ id: 123 }] });

    await expect(loadRemoteProviderModels('ciyuantong', 'sk-test-key')).rejects.toThrow(
      'Provider model response did not include valid models',
    );
  });
});
