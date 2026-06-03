import { isDreamDiarySessionLabel, isDreamWorkflowSessionKey } from '../../../shared/session-workflow-keys';

export interface DreamSessionKeyParts {
  agentId: string;
  sessionId: string;
}

export function parseDreamSessionKey(sessionKey: string): DreamSessionKeyParts | null {
  if (!sessionKey.startsWith('agent:')) return null;
  const parts = sessionKey.split(':');
  if (parts.length !== 4 || parts[2] !== 'dream' || !parts[3]) return null;

  return {
    agentId: parts[1] || 'main',
    sessionId: parts[3],
  };
}

export function isDreamSessionKey(sessionKey: string): boolean {
  return isDreamWorkflowSessionKey(sessionKey);
}

export function isDreamSidebarSession(
  sessionKey: string,
  label?: string | null,
): boolean {
  return isDreamSessionKey(sessionKey) || isDreamDiarySessionLabel(label);
}

export function buildDreamSessionKey(agentId: string | null | undefined): string {
  const normalizedAgentId = typeof agentId === 'string' && agentId.trim()
    ? agentId.trim()
    : 'main';
  return `agent:${normalizedAgentId}:dream:main`;
}
