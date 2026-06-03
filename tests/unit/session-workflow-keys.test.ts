import { describe, expect, it } from 'vitest';
import {
  dedupeSessionsByTranscriptId,
  getWorkflowSessionKeyPriority,
  isDreamDiarySessionLabel,
  isDreamWorkflowSessionKey,
  shouldPreferWorkflowSessionKey,
} from '../../shared/session-workflow-keys';

describe('session workflow keys', () => {
  it('recognizes OpenClaw dream narrative session keys', () => {
    expect(isDreamWorkflowSessionKey('agent:main:dream:main')).toBe(true);
    expect(isDreamWorkflowSessionKey('agent:main:dreaming-narrative-light-abc-123')).toBe(true);
    expect(isDreamWorkflowSessionKey('agent:main:session-1779995035979')).toBe(false);
  });

  it('prefers dream workflow keys over generic session aliases', () => {
    expect(shouldPreferWorkflowSessionKey(
      'agent:main:dreaming-narrative-light-abc-123',
      'agent:main:session-1779995035979',
    )).toBe(true);
    expect(shouldPreferWorkflowSessionKey(
      'agent:main:session-1779995035979',
      'agent:main:dreaming-narrative-light-abc-123',
    )).toBe(false);
    expect(getWorkflowSessionKeyPriority('agent:main:dreaming-narrative-rem-x')).toBeGreaterThan(
      getWorkflowSessionKeyPriority('agent:main:session-1'),
    );
  });

  it('dedupes duplicate transcript aliases and keeps the dream key', () => {
    const transcriptId = '15e5162a-395e-48c4-8a66-eec7b1a3d991';
    const deduped = dedupeSessionsByTranscriptId([
      {
        key: 'agent:main:session-1779995035979',
        sessionId: transcriptId,
        updatedAt: 2,
      },
      {
        key: 'agent:main:dreaming-narrative-light-2352e97903aa-1779994992381',
        sessionId: transcriptId,
        updatedAt: 1,
      },
      {
        key: 'agent:main:main',
        updatedAt: 3,
      },
    ]);

    expect(deduped.map((session) => session.key)).toEqual([
      'agent:main:dreaming-narrative-light-2352e97903aa-1779994992381',
      'agent:main:main',
    ]);
  });

  it('detects dream diary labels used by narrative sessions', () => {
    expect(isDreamDiarySessionLabel('Write a dream diary entry from these memory fragments')).toBe(true);
    expect(isDreamDiarySessionLabel('Deep AI Worker')).toBe(false);
  });
});
