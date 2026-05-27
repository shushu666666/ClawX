#!/usr/bin/env node

/**
 * 将 ~/.openclaw/agents 下各 agent 的 sessions 目录中，
 * 未登记到 sessions.json 的 UUID 格式 transcript 补回索引。
 *
 * 用法:
 *   node scripts/reconcile-orphan-sessions.js           # 预览（dry-run）
 *   node scripts/reconcile-orphan-sessions.js --yes     # 写入 sessions.json
 *   node scripts/reconcile-orphan-sessions.js --yes --agent main
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const OPENCLAW_DIR = path.join(os.homedir(), '.openclaw', 'agents');
const UUID_JSONL_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/i;

function parseArgs(argv) {
  const args = { dryRun: true, agentFilter: null };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--yes') args.dryRun = false;
    else if (a === '--agent') args.agentFilter = argv[++i] || null;
    else if (a.startsWith('--agent=')) args.agentFilter = a.slice('--agent='.length);
  }
  return args;
}

function isValidSessionKey(sessionKey) {
  return !!sessionKey && sessionKey.startsWith('agent:');
}

function indexSessionEntries(document) {
  const entries = {};
  if (Array.isArray(document.sessions)) {
    for (const session of document.sessions) {
      const sessionKey = typeof session.key === 'string'
        ? session.key
        : (typeof session.sessionKey === 'string' ? session.sessionKey : '');
      if (!isValidSessionKey(sessionKey)) continue;
      entries[sessionKey] = { ...session, key: sessionKey };
    }
    return entries;
  }
  for (const [sessionKey, entry] of Object.entries(document)) {
    if (!isValidSessionKey(sessionKey)) continue;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    entries[sessionKey] = { ...entry, key: sessionKey };
  }
  return entries;
}

function indexSessionIds(entries) {
  const ids = new Set();
  for (const entry of Object.values(entries)) {
    const sessionId = typeof entry.sessionId === 'string'
      ? entry.sessionId.trim()
      : (typeof entry.id === 'string' ? entry.id.trim() : '');
    if (sessionId) ids.add(sessionId.replace(/\.jsonl$/i, ''));
  }
  return ids;
}

function parseTimestampMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function readSessionHeader(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const firstLine = raw.split('\n').find((line) => line.trim());
  if (!firstLine) return null;
  const parsed = JSON.parse(firstLine);
  if (parsed.type !== 'session' || !parsed.id) return null;
  return {
    sessionId: String(parsed.id).trim(),
    createdAtMs: parseTimestampMs(parsed.timestamp) ?? Date.now(),
  };
}

function readLastTranscriptTimestampMs(filePath) {
  const lines = fs.readFileSync(filePath, 'utf8').split('\n').filter((line) => line.trim());
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(lines[i]);
      const message = parsed.message && typeof parsed.message === 'object' ? parsed.message : parsed;
      const ts = parseTimestampMs(message.timestamp ?? parsed.timestamp);
      if (ts !== undefined) return ts;
    } catch {
      // ignore
    }
  }
  return undefined;
}

function extractTextFromMessageContent(content) {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text.trim())
    .filter(Boolean)
    .join('\n')
    .trim();
}

function readFirstUserMessageLabel(filePath) {
  const lines = fs.readFileSync(filePath, 'utf8').split('\n').filter((line) => line.trim());
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line);
      const message = parsed.message && typeof parsed.message === 'object' ? parsed.message : parsed;
      if (message.role !== 'user') continue;
      const text = extractTextFromMessageContent(message.content);
      if (!text) continue;
      return text.length > 50 ? `${text.slice(0, 50)}...` : text;
    } catch {
      // ignore
    }
  }
  return undefined;
}

function chooseAvailableSessionKey(agentId, createdAtMs, entries, reservedKeys) {
  const base = `agent:${agentId}:session-${Math.trunc(createdAtMs)}`;
  let candidate = base;
  let attempt = 2;
  while (entries[candidate] || reservedKeys.has(candidate)) {
    candidate = `${base}-${attempt}`;
    attempt += 1;
  }
  reservedKeys.add(candidate);
  return candidate;
}

function buildReconciledSessionEntry({ sessionId, sessionFile, updatedAt, label }) {
  const entry = {
    sessionId,
    updatedAt,
    chatType: 'direct',
    deliveryContext: { channel: 'webchat' },
    lastChannel: 'webchat',
    origin: {
      label: 'Deep AI Worker',
      provider: 'webchat',
      surface: 'webchat',
      chatType: 'direct',
    },
    sessionFile,
    systemSent: false,
    abortedLastRun: false,
  };
  if (label) {
    entry.label = label;
    entry.firstUserMessagePreview = label;
  }
  return entry;
}

function buildObjectMapDocument(entries) {
  return Object.fromEntries(
    Object.entries(entries).map(([sessionKey, entry]) => {
      const normalized = { ...entry };
      if (normalized.key === sessionKey) delete normalized.key;
      return [sessionKey, normalized];
    }),
  );
}

function reconcileAgent(agentId, sessionsDir, dryRun) {
  const sessionsJsonPath = path.join(sessionsDir, 'sessions.json');
  let document = {};
  if (fs.existsSync(sessionsJsonPath)) {
    document = JSON.parse(fs.readFileSync(sessionsJsonPath, 'utf8'));
  }
  const entries = indexSessionEntries(document);
  const indexedSessionIds = indexSessionIds(entries);
  const reservedKeys = new Set();
  const added = [];

  for (const fileName of fs.readdirSync(sessionsDir)) {
    if (!UUID_JSONL_PATTERN.test(fileName)) continue;
    const sessionId = fileName.replace(/\.jsonl$/i, '');
    if (indexedSessionIds.has(sessionId)) continue;

    const transcriptPath = path.join(sessionsDir, fileName);
    const header = readSessionHeader(transcriptPath);
    if (!header || header.sessionId !== sessionId) continue;

    const stat = fs.statSync(transcriptPath);
    const updatedAt = Math.max(
      readLastTranscriptTimestampMs(transcriptPath) ?? 0,
      stat.mtimeMs,
      header.createdAtMs,
    );
    const label = readFirstUserMessageLabel(transcriptPath);
    const sessionKey = chooseAvailableSessionKey(agentId, header.createdAtMs, entries, reservedKeys);
    entries[sessionKey] = buildReconciledSessionEntry({
      sessionId,
      sessionFile: transcriptPath,
      updatedAt,
      label,
    });
    indexedSessionIds.add(sessionId);
    added.push({ sessionKey, sessionId, label, updatedAt });
  }

  if (added.length === 0) {
    return { added: 0, rows: [] };
  }

  for (const row of added) {
    console.log(`PLAN: ${row.sessionId} -> ${row.sessionKey}${row.label ? ` (${row.label})` : ''}`);
  }

  if (!dryRun) {
    const backupPath = `${sessionsJsonPath}.bak`;
    if (fs.existsSync(sessionsJsonPath)) {
      fs.copyFileSync(sessionsJsonPath, backupPath);
    }
    const nextDocument = Array.isArray(document.sessions)
      ? {
          ...document,
          sessions: [
            ...document.sessions,
            ...added.map((row) => ({ ...entries[row.sessionKey], key: row.sessionKey })),
          ],
        }
      : buildObjectMapDocument(entries);
    fs.writeFileSync(sessionsJsonPath, `${JSON.stringify(nextDocument, null, 2)}\n`, 'utf8');
    console.log(`WROTE: ${sessionsJsonPath} (+${added.length}, backup: ${backupPath})`);
  }

  return { added: added.length, rows: added };
}

function main() {
  const args = parseArgs(process.argv);
  console.log(`=== Orphan Session Reconcile ===`);
  console.log(`Mode: ${args.dryRun ? 'DRY RUN' : 'LIVE'}`);
  if (args.agentFilter) console.log(`Agent filter: ${args.agentFilter}`);
  console.log('');

  if (!fs.existsSync(OPENCLAW_DIR)) {
    console.log('No agents directory found.');
    return;
  }

  let totalAdded = 0;
  for (const agent of fs.readdirSync(OPENCLAW_DIR, { withFileTypes: true })) {
    if (!agent.isDirectory()) continue;
    if (args.agentFilter && agent.name !== args.agentFilter) continue;
    const sessionsDir = path.join(OPENCLAW_DIR, agent.name, 'sessions');
    if (!fs.existsSync(sessionsDir)) continue;
    console.log(`Agent: ${agent.name}`);
    const result = reconcileAgent(agent.name, sessionsDir, args.dryRun);
    totalAdded += result.added;
    console.log(`  added: ${result.added}`);
    console.log('');
  }

  console.log(`Total planned/restored: ${totalAdded}`);
}

main();
