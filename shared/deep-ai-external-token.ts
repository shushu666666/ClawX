export const DEEP_AI_EXTERNAL_TOKEN_MIN_LENGTH = 12;

export function normalizeDeepAiExternalToken(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function isUsableDeepAiExternalToken(value: unknown): boolean {
  return normalizeDeepAiExternalToken(value).length >= DEEP_AI_EXTERNAL_TOKEN_MIN_LENGTH;
}

export function validateDeepAiExternalToken(value: unknown): string | null {
  const token = normalizeDeepAiExternalToken(value);
  if (token && token.length < DEEP_AI_EXTERNAL_TOKEN_MIN_LENGTH) {
    return `DEEP_AI_EXTERNAL_TOKEN must be at least ${DEEP_AI_EXTERNAL_TOKEN_MIN_LENGTH} characters`;
  }
  return null;
}
