const ENTITLEMENT_HEADER = 'DAW-ENTITLEMENT-v1';
const REQUEST_HEADER = 'DAW-ACTIVATION-REQUEST-v1';

function encodeEnvelope(header: string, payload: unknown): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  return `${header}\n${body}\n`;
}

function decodeEnvelope(content: string, header: string, strictHeader = false): unknown {
  const trimmed = content.trim();
  const [firstLine, ...bodyLines] = trimmed.split(/\r?\n/);
  if (firstLine === header) {
    const body = bodyLines.join('').replace(/\s/g, '');
    const json = Buffer.from(body, 'base64').toString('utf8');
    return JSON.parse(json) as unknown;
  }
  if (strictHeader) {
    throw new Error(`Invalid license envelope header: expected ${header}`);
  }
  return JSON.parse(trimmed) as unknown;
}

export function encodeEntitlementFile(payload: unknown): string {
  return encodeEnvelope(ENTITLEMENT_HEADER, payload);
}

export function decodeEntitlementFile(content: string): unknown {
  return decodeEnvelope(content, ENTITLEMENT_HEADER, true);
}

export function encodeActivationRequestFile(payload: unknown): string {
  return encodeEnvelope(REQUEST_HEADER, payload);
}

export function decodeActivationRequestFile(content: string): unknown {
  return decodeEnvelope(content, REQUEST_HEADER);
}
