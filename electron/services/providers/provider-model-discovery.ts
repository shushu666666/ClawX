import { getProviderConfig } from '../../utils/provider-registry';

export interface DiscoveredProviderModel {
  id: string;
  name: string;
}

export interface ProviderModelDiscoveryResult {
  models: DiscoveredProviderModel[];
}

type ModelDiscoveryAuthStrategy = {
  headers: Record<string, string>;
};

function buildModelDiscoveryUrls(baseUrl: string): string[] {
  const httpUrl = `${baseUrl.replace(/\/+$/, '')}/models`;
  const urls = [httpUrl];
  if (httpUrl.startsWith('http://')) {
    urls.push(`https://${httpUrl.slice('http://'.length)}`);
  }
  return Array.from(new Set(urls));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function normalizeOpenAiModelResponse(data: unknown): DiscoveredProviderModel[] {
  if (!isRecord(data) || !Array.isArray(data.data)) {
    throw new Error('Provider model response did not match the OpenAI-compatible schema');
  }

  const seen = new Set<string>();
  const models: DiscoveredProviderModel[] = [];

  for (const entry of data.data) {
    if (!isRecord(entry) || typeof entry.id !== 'string') {
      continue;
    }

    const id = entry.id.trim();
    if (!id || seen.has(id)) {
      continue;
    }

    seen.add(id);
    models.push({ id, name: id });
  }

  if (models.length === 0) {
    throw new Error('Provider returned no available models');
  }

  return models;
}

export async function discoverProviderModels(
  providerId: string,
  apiKey: string,
): Promise<ProviderModelDiscoveryResult> {
  if (providerId !== 'ciyuantong') {
    throw new Error('Remote model discovery is not supported for this provider');
  }

  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error('API key is required to load models');
  }

  const config = getProviderConfig(providerId);
  if (!config?.baseUrl) {
    throw new Error('Provider model discovery is not configured');
  }

  const modelUrls = buildModelDiscoveryUrls(config.baseUrl);
  const authStrategies: ModelDiscoveryAuthStrategy[] = [
    {
      headers: { Authorization: `Bearer ${trimmedKey}` },
    },
    {
      headers: { 'x-api-key': trimmedKey },
    },
  ];

  let response: Response | null = null;
  let hadNetworkFailure = false;
  for (const modelsUrl of modelUrls) {
    for (const strategy of authStrategies) {
      try {
        response = await fetch(modelsUrl, {
          method: 'GET',
          headers: strategy.headers,
        });
      } catch {
        hadNetworkFailure = true;
        break;
      }

      if (response.status === 401 || response.status === 403) {
        continue;
      }

      break;
    }

    if (response && response.status !== 401 && response.status !== 403) {
      break;
    }
  }

  if (!response || response.status === 401 || response.status === 403) {
    if (!response && hadNetworkFailure) {
      throw new Error('Failed to load provider models');
    }
    throw new Error('Provider rejected the API key');
  }

  if (!response.ok) {
    throw new Error(`Provider returned HTTP ${response.status} while loading models`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('json')) {
    throw new Error('Provider returned non-JSON model data');
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('Provider returned non-JSON model data');
  }

  return { models: normalizeOpenAiModelResponse(payload) };
}
