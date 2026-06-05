import { hostApiFetch } from '@/lib/host-api';

export interface RemoteProviderModelOption {
  id: string;
  name: string;
}

interface RemoteProviderModelResponse {
  success?: boolean;
  models?: unknown;
}

function normalizeRemoteModels(response: RemoteProviderModelResponse): RemoteProviderModelOption[] {
  if (!Array.isArray(response.models)) {
    throw new Error('Provider model response did not include valid models');
  }

  const models = response.models
    .map((entry): RemoteProviderModelOption | null => {
      if (
        typeof entry !== 'object'
        || entry === null
        || !('id' in entry)
        || typeof (entry as { id?: unknown }).id !== 'string'
      ) {
        return null;
      }

      const id = (entry as { id: string }).id.trim();
      if (!id) {
        return null;
      }

      const name = 'name' in entry && typeof (entry as { name?: unknown }).name === 'string'
        ? (entry as { name: string }).name.trim() || id
        : id;
      return { id, name };
    })
    .filter((entry): entry is RemoteProviderModelOption => entry !== null);

  if (models.length === 0) {
    throw new Error('Provider model response did not include valid models');
  }

  return models;
}

export async function loadRemoteProviderModels(
  providerId: string,
  apiKey: string,
): Promise<RemoteProviderModelOption[]> {
  const response = await hostApiFetch<RemoteProviderModelResponse>(
    `/api/provider-vendors/${encodeURIComponent(providerId)}/models`,
    {
      method: 'POST',
      body: JSON.stringify({ apiKey }),
    },
  );

  return normalizeRemoteModels(response);
}
