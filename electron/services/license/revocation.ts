import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';

type RevocationCache = {
  updatedAt: string;
  revokedEntitlementIds: string[];
};

function revocationCachePath(): string {
  return join(app.getPath('userData'), 'license', 'revocation-cache.json');
}

export async function readRevokedEntitlementIds(): Promise<Set<string>> {
  const path = revocationCachePath();
  if (!existsSync(path)) {
    return new Set();
  }
  try {
    const raw = JSON.parse(await readFile(path, 'utf8')) as RevocationCache;
    return new Set(raw.revokedEntitlementIds ?? []);
  } catch {
    return new Set();
  }
}

export async function syncRevocationList(): Promise<void> {
  const url = process.env.LICENSE_REVOCATION_URL?.trim();
  if (!url) {
    return;
  }

  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`吊销列表同步失败：HTTP ${response.status}`);
  }

  const body = (await response.json()) as {
    revokedEntitlementIds?: string[];
    revokedIds?: string[];
    updatedAt?: string;
  };
  const ids = body.revokedEntitlementIds ?? body.revokedIds ?? [];
  const cache: RevocationCache = {
    updatedAt: body.updatedAt ?? new Date().toISOString(),
    revokedEntitlementIds: ids.filter((id) => typeof id === 'string'),
  };

  await mkdir(join(app.getPath('userData'), 'license'), { recursive: true });
  await writeFile(revocationCachePath(), JSON.stringify(cache, null, 2), 'utf8');
}

export function isEntitlementRevoked(entitlementId: string, revoked: Set<string>): boolean {
  return revoked.has(entitlementId);
}
