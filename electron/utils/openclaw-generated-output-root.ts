import { withConfigLock } from './config-mutex';
import {
  readOpenClawRuntimeConfig,
  writeOpenClawRuntimeConfig,
  type OpenClawConfigRecord,
} from './openclaw-config-assembler';

const GENERATED_OUTPUT_ROOT_KEY = 'tools.media.generatedOutputRoot';

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

function readGeneratedOutputRootFromConfig(config: OpenClawConfigRecord): string {
  const tools = asObject(config.tools);
  const media = asObject(tools.media);
  const value = media.generatedOutputRoot;
  return typeof value === 'string' ? value.trim() : '';
}

function writeGeneratedOutputRootToConfig(
  config: OpenClawConfigRecord,
  nextValue: string,
): OpenClawConfigRecord {
  const normalized = nextValue.trim();
  const nextConfig: OpenClawConfigRecord = { ...config };
  const tools = asObject(nextConfig.tools);
  const media = asObject(tools.media);

  if (normalized) {
    media.generatedOutputRoot = normalized;
    tools.media = media;
    nextConfig.tools = tools;
    return nextConfig;
  }

  delete media.generatedOutputRoot;
  if (Object.keys(media).length > 0) {
    tools.media = media;
  } else {
    delete tools.media;
  }

  if (Object.keys(tools).length > 0) {
    nextConfig.tools = tools;
  } else {
    delete nextConfig.tools;
  }

  return nextConfig;
}

export function getGeneratedOutputRootConfigKey(): string {
  return GENERATED_OUTPUT_ROOT_KEY;
}

export async function getOpenClawGeneratedOutputRoot(): Promise<string> {
  const config = await readOpenClawRuntimeConfig();
  return readGeneratedOutputRootFromConfig(config);
}

export async function setOpenClawGeneratedOutputRoot(value: string): Promise<string> {
  const normalized = value.trim();
  await withConfigLock(async () => {
    const config = await readOpenClawRuntimeConfig();
    const nextConfig = writeGeneratedOutputRootToConfig(config, normalized);
    await writeOpenClawRuntimeConfig(nextConfig);
  });
  return normalized;
}

export async function unsetOpenClawGeneratedOutputRoot(): Promise<void> {
  await withConfigLock(async () => {
    const config = await readOpenClawRuntimeConfig();
    const nextConfig = writeGeneratedOutputRootToConfig(config, '');
    await writeOpenClawRuntimeConfig(nextConfig);
  });
}
