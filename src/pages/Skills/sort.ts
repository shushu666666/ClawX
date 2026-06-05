import type { SkillSnapshot } from '@/types/skill';

/**
 * Sort skills for display: most recently updated first (by file mtime).
 * Skills without an updatedAt fall back to the end, then sort by name/id
 * for a stable, deterministic order.
 */
export function compareSkillsForDisplay(a: SkillSnapshot, b: SkillSnapshot): number {
  const ta = typeof a.updatedAt === 'number' ? a.updatedAt : -Infinity;
  const tb = typeof b.updatedAt === 'number' ? b.updatedAt : -Infinity;
  if (ta !== tb) {
    return tb - ta;
  }
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);
}
