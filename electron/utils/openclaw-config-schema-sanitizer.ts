import { join } from 'path';
import { pathToFileURL } from 'node:url';
import { getOpenClawResolvedDir } from './paths';

interface OpenClawSchemaIssue {
  code?: string;
  keys?: unknown[];
  path?: Array<string | number>;
}

interface OpenClawSchemaParseError {
  issues?: OpenClawSchemaIssue[];
}

interface OpenClawSchemaParseSuccess {
  success: true;
}

interface OpenClawSchemaParseFailure {
  success: false;
  error?: OpenClawSchemaParseError;
}

export interface OpenClawConfigSchema {
  safeParse(input: unknown): OpenClawSchemaParseSuccess | OpenClawSchemaParseFailure;
}

export interface UnknownKeySanitizeResult {
  modified: boolean;
  removedPaths: string[];
}

const MAX_SCHEMA_SANITIZE_PASSES = 20;

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function getParentAtPath(root: unknown, path: Array<string | number>): unknown {
  let current = root;
  for (const segment of path) {
    if (Array.isArray(current) && typeof segment === 'number') {
      current = current[segment];
      continue;
    }
    if (isObjectRecord(current) && typeof segment === 'string') {
      current = current[segment];
      continue;
    }
    return undefined;
  }
  return current;
}

function deleteUnknownKey(root: unknown, parentPath: Array<string | number>, key: string): boolean {
  const parent = getParentAtPath(root, parentPath);
  if (!isObjectRecord(parent) || !(key in parent)) return false;
  delete parent[key];
  return true;
}

function formatConfigPath(path: Array<string | number>, key: string): string {
  return [...path, key].map(String).join('.');
}

/**
 * Mutates `config` in place, deleting any keys that the schema reports as
 * `unrecognized_keys`. Returns a summary of what was removed.
 */
export function removeUnknownOpenClawConfigKeysWithSchema(
  config: Record<string, unknown>,
  schema: OpenClawConfigSchema,
): UnknownKeySanitizeResult {
  const removedPaths: string[] = [];

  for (let pass = 0; pass < MAX_SCHEMA_SANITIZE_PASSES; pass++) {
    const parsed = schema.safeParse(config);
    if (parsed.success) break;

    const issues = parsed.error?.issues ?? [];
    let removedThisPass = false;

    for (const issue of issues) {
      if (issue.code !== 'unrecognized_keys') continue;
      const parentPath = issue.path ?? [];
      for (const rawKey of issue.keys ?? []) {
        if (typeof rawKey !== 'string') continue;
        if (!deleteUnknownKey(config, parentPath, rawKey)) continue;
        removedPaths.push(formatConfigPath(parentPath, rawKey));
        removedThisPass = true;
      }
    }

    if (!removedThisPass) break;
  }

  return {
    modified: removedPaths.length > 0,
    removedPaths,
  };
}

async function loadOpenClawConfigSchema(): Promise<OpenClawConfigSchema> {
  const schemaPath = join(getOpenClawResolvedDir(), 'dist', 'plugin-sdk', 'config-schema.js');
  const schemaModule = await import(pathToFileURL(schemaPath).href) as { OpenClawSchema?: unknown };
  const schema = schemaModule.OpenClawSchema;
  if (!schema || typeof (schema as OpenClawConfigSchema).safeParse !== 'function') {
    throw new Error(`OpenClaw config schema not found at ${schemaPath}`);
  }
  return schema as OpenClawConfigSchema;
}

export async function removeUnknownOpenClawConfigKeys(
  config: Record<string, unknown>,
): Promise<UnknownKeySanitizeResult> {
  const schema = await loadOpenClawConfigSchema();
  return removeUnknownOpenClawConfigKeysWithSchema(config, schema);
}
