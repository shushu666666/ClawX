type AgentIdentity = {
  id?: unknown;
};

export function normalizeAgentId(value: string | undefined | null): string {
  return (value ?? '').trim().toLowerCase() || 'main';
}

function toConfiguredAgentIds(agentsValue: unknown): string[] {
  const agents = Array.isArray(agentsValue) ? agentsValue as AgentIdentity[] : [];
  return agents
    .map((agent) => (typeof agent.id === 'string' ? normalizeAgentId(agent.id) : ''))
    .filter(Boolean);
}

function getAgentIdFromCanonicalKey(sessionKey: string): string | null {
  if (!sessionKey.startsWith('agent:')) return null;
  const parts = sessionKey.split(':');
  if (parts.length < 2 || !parts[1]) return null;
  return normalizeAgentId(parts[1]);
}

export function resolveDefaultNewSessionPrefix(
  defaultAgentIdValue: string | undefined | null,
  agentsValue: unknown,
): string {
  const defaultAgentId = normalizeAgentId(defaultAgentIdValue);
  const configuredAgentIds = toConfiguredAgentIds(agentsValue);

  if (configuredAgentIds.includes(defaultAgentId)) {
    return `agent:${defaultAgentId}`;
  }

  return `agent:${configuredAgentIds[0] || defaultAgentId || 'main'}`;
}

// Resolve the agent prefix for a brand-new session.
//
// A subagent must be able to spawn additional sessions of its own (see #127),
// so we keep the current session's agent as long as it is still configured.
// Only when there is no usable current agent (cold start, or the agent was
// removed) do we fall back to the configured default / first available agent.
export function resolveNewSessionPrefix(
  currentSessionKey: string,
  defaultAgentIdValue: string | undefined | null,
  agentsValue: unknown,
): string {
  const configuredAgentIds = toConfiguredAgentIds(agentsValue);
  const currentAgentId = getAgentIdFromCanonicalKey(currentSessionKey);
  if (currentAgentId && configuredAgentIds.includes(currentAgentId)) {
    return `agent:${currentAgentId}`;
  }

  return resolveDefaultNewSessionPrefix(defaultAgentIdValue, agentsValue);
}
