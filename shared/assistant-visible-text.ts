const QUOTED_TEXT_RE =
  /"([^"\\]|\\.)*"|(?<![A-Za-z0-9])'([^'\\]|\\.)*'(?![A-Za-z0-9])|“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』/g;

const LEAKED_REASONING_OPENING_RE =
  /^(?:The user(?:\s+(?:said|says|sent|asked|asks|wants|needs|provided|confirmed|confirms|is asking|is requesting|is confirming|has asked|has sent|has provided|has confirmed))?\b|User\s+(?:said|says|asked|asks|wants|needs|provided|confirmed)\b|They(?:'re| are)\s+(?:asking|confirming|saying|telling|requesting)\b|It (?:looks|seems) like the user\b|Looks like the user\b)/i;

const SELF_INSTRUCTION_RE =
  /\b(?:I should|I need to|I can|I will|I'll|I\u2019ll|I must|I have to|let me|need to)\b/i;

const RESPONSE_ACTION_RE =
  /\b(?:respond|reply|answer|ask|tell|mention|explain|clarify|engage|say|include|avoid|keep|share|provide)\b/i;

const META_SUBJECT_RE =
  /\b(?:the user|user|they|their|prompt|question|request|asked|said|wants|needs|provided|confirmed)\b/i;

const ASSISTANT_CONTROL_TEXT_RE = /^(?:HEARTBEAT_OK|NO_REPLY)\s*$/;
type AssistantControlVisibleText = 'HEARTBEAT_OK' | 'NO_REPLY';

type MessageLike = {
  role?: unknown;
  content?: unknown;
  text?: unknown;
};

type SanitizedValue = {
  value: unknown;
  changed: boolean;
  leakedControlText?: AssistantControlVisibleText;
};

function withoutQuotedText(value: string): string {
  return value.replace(QUOTED_TEXT_RE, '');
}

function hasLeakedReasoningOpening(value: string): boolean {
  return LEAKED_REASONING_OPENING_RE.test(withoutQuotedText(value.trimStart()));
}

function isLeakedReasoningPrefix(value: string): boolean {
  const signalText = withoutQuotedText(value.trim()).replace(/\s+/g, ' ');
  if (signalText.length < 40 || signalText.length > 1500) {
    return false;
  }

  return LEAKED_REASONING_OPENING_RE.test(signalText)
    && SELF_INSTRUCTION_RE.test(signalText)
    && RESPONSE_ACTION_RE.test(signalText)
    && META_SUBJECT_RE.test(signalText);
}

function isPlausibleVisibleAnswer(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 2) return false;
  if (trimmed.startsWith('```')) return false;
  if (hasLeakedReasoningOpening(trimmed)) return false;
  return true;
}

function extractTrailingControlText(value: string): string | null {
  const match = /(HEARTBEAT_OK|NO_REPLY)\s*$/i.exec(value);
  if (!match) return null;

  const token = match[1]?.toUpperCase() ?? '';
  const prefix = value.slice(0, match.index).trim();
  if (!token || !isLeakedReasoningPrefix(prefix)) {
    return null;
  }

  return token;
}

export function getLeakedAssistantControlText(text: string): AssistantControlVisibleText | null {
  if (!text) return null;

  const normalized = text.replace(/\r\n/g, '\n');
  const body = normalized.trimStart();
  if (!hasLeakedReasoningOpening(body)) {
    return null;
  }

  const controlText = extractTrailingControlText(body);
  return controlText === 'HEARTBEAT_OK' || controlText === 'NO_REPLY'
    ? controlText
    : null;
}

function stripOneLeakedReasoningPrelude(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n');
  const leadingWhitespace = normalized.match(/^\s*/)?.[0] ?? '';
  const body = normalized.slice(leadingWhitespace.length);

  if (!hasLeakedReasoningOpening(body)) {
    return text;
  }

  const trailingControlText = extractTrailingControlText(body);
  if (trailingControlText) {
    return leadingWhitespace + trailingControlText;
  }

  const newlineRunRe = /\n+/g;
  let match: RegExpExecArray | null;
  while ((match = newlineRunRe.exec(body)) !== null) {
    const prefix = body.slice(0, match.index).trim();
    const remainder = body.slice(match.index + match[0].length).trimStart();

    if (prefix.length > 1500) {
      break;
    }

    if (isLeakedReasoningPrefix(prefix) && isPlausibleVisibleAnswer(remainder)) {
      return leadingWhitespace + remainder;
    }
  }

  return text;
}

export function sanitizeAssistantVisibleText(text: string): string {
  if (!text) return text;

  let current = text;
  for (let index = 0; index < 3; index += 1) {
    const next = stripOneLeakedReasoningPrelude(current);
    if (next === current) {
      return current;
    }
    current = next;
  }
  return current;
}

export function isAssistantControlVisibleText(text: string): boolean {
  return ASSISTANT_CONTROL_TEXT_RE.test(text.trim());
}

function sanitizeAssistantMessageContent(content: unknown): SanitizedValue {
  if (typeof content === 'string') {
    const leakedControlText = getLeakedAssistantControlText(content) ?? undefined;
    const sanitized = sanitizeAssistantVisibleText(content);
    return { value: sanitized, changed: sanitized !== content, leakedControlText };
  }

  if (!Array.isArray(content)) {
    return { value: content, changed: false };
  }

  let changed = false;
  let leakedControlText: AssistantControlVisibleText | undefined;
  const nextContent = content.map((block) => {
    if (!block || typeof block !== 'object' || Array.isArray(block)) {
      return block;
    }

    const record = block as Record<string, unknown>;
    if (record.type !== 'text' || typeof record.text !== 'string') {
      return block;
    }

    leakedControlText = leakedControlText ?? getLeakedAssistantControlText(record.text) ?? undefined;
    const sanitizedText = sanitizeAssistantVisibleText(record.text);
    if (sanitizedText === record.text) {
      return block;
    }

    changed = true;
    return {
      ...record,
      text: sanitizedText,
    };
  });

  return { value: changed ? nextContent : content, changed, leakedControlText };
}

export function sanitizeAssistantMessageVisibleText<T extends MessageLike>(message: T): T {
  if (message.role !== 'assistant') {
    return message;
  }

  const sanitizedContent = sanitizeAssistantMessageContent(message.content);
  const sanitizedText = typeof message.text === 'string'
    ? sanitizeAssistantVisibleText(message.text)
    : message.text;

  const textChanged = sanitizedText !== message.text;
  if (!sanitizedContent.changed && !textChanged) {
    return message;
  }

  return {
    ...message,
    ...(sanitizedContent.changed ? { content: sanitizedContent.value } : {}),
    ...(textChanged ? { text: sanitizedText } : {}),
    ...(sanitizedContent.leakedControlText ? {
      _assistantControlFromLeakedReasoning: sanitizedContent.leakedControlText,
    } : {}),
  } as T;
}
