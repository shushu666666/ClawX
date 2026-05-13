import { constants } from 'node:fs';
import { access, copyFile, mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';

type AtomicJsonWriteOptions = {
  backupCurrent?: boolean;
  backupPath?: string;
  trailingNewline?: boolean;
};

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export async function atomicWriteJsonWithBackup(
  filePath: string,
  data: unknown,
  options: AtomicJsonWriteOptions = {},
): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });

  if (options.backupCurrent === true && await fileExists(filePath)) {
    const backupPath = options.backupPath ?? `${filePath}.bak`;
    await mkdir(dirname(backupPath), { recursive: true });
    await copyFile(filePath, backupPath);
  }

  const suffix = options.trailingNewline === false ? '' : '\n';
  const nextRaw = `${JSON.stringify(data, null, 2)}${suffix}`;
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${randomUUID()}`;
  await writeFile(tempPath, nextRaw, 'utf8');

  try {
    await rename(tempPath, filePath);
  } catch {
    await writeFile(filePath, nextRaw, 'utf8');
    try {
      await unlink(tempPath);
    } catch {
      // ignore temp cleanup failures after fallback write
    }
  }
}
