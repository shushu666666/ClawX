import { describe, expect, it } from 'vitest';
import { compareSkillsForDisplay } from '@/pages/Skills/sort';
import type { SkillSnapshot } from '@/types/skill';

function makeSkill(id: string, name: string, updatedAt?: number): SkillSnapshot {
  return {
    id,
    name,
    description: '',
    enabled: false,
    ready: false,
    icon: '',
    updatedAt,
  } as SkillSnapshot;
}

describe('skills sort', () => {
  it('sorts skills by updatedAt descending (most recent first)', () => {
    const skills = [
      makeSkill('old', 'Old', 1_000),
      makeSkill('newest', 'Newest', 3_000),
      makeSkill('mid', 'Mid', 2_000),
    ];

    const sorted = [...skills].sort(compareSkillsForDisplay);

    expect(sorted.map((skill) => skill.id)).toEqual(['newest', 'mid', 'old']);
  });

  it('places skills without updatedAt after those that have it', () => {
    const skills = [
      makeSkill('no-time', 'AAA'),
      makeSkill('has-time', 'ZZZ', 1_000),
    ];

    const sorted = [...skills].sort(compareSkillsForDisplay);

    expect(sorted.map((skill) => skill.id)).toEqual(['has-time', 'no-time']);
  });

  it('falls back to name A-Z then id when updatedAt is equal or missing', () => {
    const skills = [
      makeSkill('zeta', 'Zeta'),
      makeSkill('alpha-2', 'alpha'),
      makeSkill('alpha-1', 'Alpha'),
      makeSkill('beta', 'Beta'),
    ];

    const sorted = [...skills].sort(compareSkillsForDisplay);

    expect(sorted.map((skill) => skill.id)).toEqual(['alpha-1', 'alpha-2', 'beta', 'zeta']);
  });
});
