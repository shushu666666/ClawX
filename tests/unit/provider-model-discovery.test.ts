import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { discoverProviderModels } from '../../electron/services/providers/provider-model-discovery';

describe('provider model discovery', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads ciyuantong models from the OpenAI-compatible models endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        data: [
          { id: 'deepseek-chat', object: 'model' },
          { id: 'qwen-plus', object: 'model' },
          { id: '  ', object: 'model' },
        ],
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await discoverProviderModels('ciyuantong', 'sk-test-key');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://exchange.szdeepdata.cn/v1/models',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: 'Bearer sk-test-key',
        }),
      }),
    );
    expect(result).toEqual({
      models: [
        { id: 'deepseek-chat', name: 'deepseek-chat' },
        { id: 'qwen-plus', name: 'qwen-plus' },
      ],
    });
  });

  it('falls back to x-api-key when ciyuantong rejects bearer auth on model discovery', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'unauthorized' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          data: [
            { id: 'qwen-plus', object: 'model' },
          ],
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await discoverProviderModels('ciyuantong', 'sk-test-key');

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://exchange.szdeepdata.cn/v1/models',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer sk-test-key',
        }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://exchange.szdeepdata.cn/v1/models',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-api-key': 'sk-test-key',
        }),
      }),
    );
    expect(result).toEqual({
      models: [
        { id: 'qwen-plus', name: 'qwen-plus' },
      ],
    });
  });

  it('rejects unsupported providers', async () => {
    await expect(discoverProviderModels('openrouter', 'sk-test-key')).rejects.toThrow(
      'Remote model discovery is not supported for this provider',
    );
  });

  it('requires an API key', async () => {
    await expect(discoverProviderModels('ciyuantong', '   ')).rejects.toThrow(
      'API key is required to load models',
    );
  });

  it('returns actionable errors for empty model lists', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ));

    await expect(discoverProviderModels('ciyuantong', 'sk-test-key')).rejects.toThrow(
      'Provider returned no available models',
    );
  });

  it('returns actionable errors for auth failures without leaking the key', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'bad key sk-test-key' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    ));

    await expect(discoverProviderModels('ciyuantong', 'sk-test-key')).rejects.toThrow(
      'Provider rejected the API key',
    );
  });

  it('returns actionable errors for invalid JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response('<html>not json</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
    ));

    await expect(discoverProviderModels('ciyuantong', 'sk-test-key')).rejects.toThrow(
      'Provider returned non-JSON model data',
    );
  });

  it('returns actionable errors for invalid response shapes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ models: ['deepseek-chat'] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ));

    await expect(discoverProviderModels('ciyuantong', 'sk-test-key')).rejects.toThrow(
      'Provider model response did not match the OpenAI-compatible schema',
    );
  });

  it('returns actionable errors for network failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('socket closed')));

    await expect(discoverProviderModels('ciyuantong', 'sk-test-key')).rejects.toThrow(
      'Failed to load provider models',
    );
  });
});
