#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const os = require('os');

const OPENCLAW_DIR = path.join(os.homedir(), '.openclaw', 'agents');

function parseArgs(argv) {
  const args = { dryRun: true, agentFilter: null, chatType: 'direct' };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--yes') args.dryRun = false;
    else if (a === '--agent') args.agentFilter = argv[++i] || null;
    else if (a.startsWith('--agent=')) args.agentFilter = a.slice('--agent='.length);
    else if (a === '--chat-type') args.chatType = argv[++i] || 'direct';
    else if (a.startsWith('--chat-type=')) args.chatType = a.slice('--chat-type='.length);
  }
  return args;
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function findDeletedFiles(agentsDir, agentFilter) {
  const results = [];
  if (!fs.existsSync(agentsDir)) return results;
  const agents = fs.readdirSync(agentsDir, { withFileTypes: true }).filter(d => d.isDirectory());

  for (const agent of agents) {
    if (agentFilter && agent.name !== agentFilter) continue;
    const sessionsDir = path.join(agentsDir, agent.name, 'sessions');
    if (!fs.existsSync(sessionsDir)) continue;

    const files = fs.readdirSync(sessionsDir, { withFileTypes: true });
    for (const file of files) {
      if (file.isFile() && parseDeletedTranscriptFile(file.name)) {
        results.push({
          agentId: agent.name,
          sessionsDir,
          deletedFile: file.name,
          fullPath: path.join(sessionsDir, file.name),
        });
      }
    }
  }
  return results.sort((left, right) => {
    const agentCompare = left.agentId.localeCompare(right.agentId);
    if (agentCompare !== 0) return agentCompare;
    return left.deletedFile.localeCompare(right.deletedFile);
  });
}

function stripJsonl(filename) {
  return filename.replace(/\.jsonl$/i, '');
}

function parseDeletedTranscriptFile(filename) {
  const defaultDeleted = filename.match(/^(.+)\.deleted\.jsonl$/i);
  if (defaultDeleted) {
    const sessionId = defaultDeleted[1];
    return {
      sessionId,
      originalFile: `${sessionId}.jsonl`,
    };
  }

  const timestampedDeleted = filename.match(/^(.+\.jsonl)\.deleted\.[^/]+$/i);
  if (timestampedDeleted) {
    const originalFile = timestampedDeleted[1];
    return {
      sessionId: stripJsonl(originalFile),
      originalFile,
    };
  }

  return null;
}

function isSessionArrayDocument(sessionsData) {
  return Array.isArray(sessionsData.sessions);
}

function sessionEntries(sessionsData) {
  if (isSessionArrayDocument(sessionsData)) {
    return sessionsData.sessions
      .filter(entry => entry && typeof entry === 'object' && !Array.isArray(entry))
      .map(entry => ({
        key: typeof entry.key === 'string'
          ? entry.key
          : (typeof entry.sessionKey === 'string' ? entry.sessionKey : null),
        entry,
      }));
  }

  return Object.entries(sessionsData)
    .filter(([, entry]) => entry && typeof entry === 'object' && !Array.isArray(entry))
    .map(([key, entry]) => ({ key, entry }));
}

function hasSessionKey(sessionsData, sessionKey) {
  return sessionEntries(sessionsData).some(entry => entry.key === sessionKey);
}

function findSessionIdKey(sessionsData, sessionId) {
  const match = sessionEntries(sessionsData).find(({ entry }) => {
    return entry.sessionId === sessionId || entry.id === sessionId;
  });
  return match ? match.key : null;
}

function safeSessionKeySuffix(value) {
  const normalized = value.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return normalized.slice(0, 80) || 'session';
}

function chooseAvailableFile(sessionsDir, preferredFile, reservedFiles) {
  const ext = '.jsonl';
  const stem = preferredFile.toLowerCase().endsWith(ext)
    ? preferredFile.slice(0, -ext.length)
    : preferredFile;
  let candidate = preferredFile;
  let attempt = 2;

  while (fs.existsSync(path.join(sessionsDir, candidate)) || reservedFiles.has(candidate)) {
    candidate = `${stem}.restored-${attempt}${ext}`;
    attempt++;
  }

  reservedFiles.add(candidate);
  return candidate;
}

function chooseSessionKey(agentId, sessionId, sessionsData, reservedKeys) {
  const base = `agent:${agentId}:restored-${safeSessionKeySuffix(sessionId)}`;
  let candidate = base;
  let attempt = 2;

  while (hasSessionKey(sessionsData, candidate) || reservedKeys.has(candidate)) {
    candidate = `${base}-${attempt}`;
    attempt++;
  }

  reservedKeys.add(candidate);
  return candidate;
}

function buildSessionEntry(addition, chatType) {
  return {
    sessionId: addition.sessionId,
    updatedAt: addition.updatedAt,
    chatType,
    sessionFile: addition.originalPath,
  };
}

function addSessionEntry(sessionsData, sessionKey, entry) {
  if (isSessionArrayDocument(sessionsData)) {
    sessionsData.sessions.push({
      ...entry,
      key: sessionKey,
    });
    return;
  }

  sessionsData[sessionKey] = entry;
}

function removeSessionEntry(sessionsData, sessionKey) {
  if (isSessionArrayDocument(sessionsData)) {
    sessionsData.sessions = sessionsData.sessions.filter((entry) => {
      return entry.key !== sessionKey && entry.sessionKey !== sessionKey;
    });
    return;
  }

  delete sessionsData[sessionKey];
}

function readLastJsonlTimestamp(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const lines = content.split('\n').filter(l => l.trim());
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const obj = JSON.parse(lines[i]);
        const ts = obj.timestamp || obj.ts || obj.createdAt || obj.time;
        if (ts) {
          const n = typeof ts === 'number' ? ts : Date.parse(ts);
          if (Number.isFinite(n)) return n;
        }
      } catch {
        // ignore malformed line
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function backupSessionsDir(sessionsDir, ts) {
  const backupDir = `${sessionsDir}.backup-${ts}`;
  fs.cpSync(sessionsDir, backupDir, { recursive: true });
  return backupDir;
}

function rollbackRenames(completedRenames, backupDir, log) {
  log(`ROLLBACK: reverting ${completedRenames.length} rename(s)`);
  for (const a of completedRenames.slice().reverse()) {
    try {
      fs.renameSync(a.originalPath, a.deletedFullPath);
      log(`ROLLED BACK: ${a.originalFile} -> ${a.deletedFile}`);
    } catch (err) {
      log(`ERROR: rollback failed for ${a.originalFile}: ${err.message} (manual recovery from ${backupDir})`);
    }
  }
}

function rollbackAgentChanges(agent, completedRenames, backupDir, log) {
  rollbackRenames(completedRenames, backupDir, log);
  for (const a of completedRenames) {
    removeSessionEntry(agent.sessionsData, a.sessionKey);
  }
}

function main() {
  const args = parseArgs(process.argv);
  const runTs = timestamp();
  const logLines = [];
  const log = (line) => {
    console.log(line);
    logLines.push(line);
  };

  log('=== Session Restore Script ===');
  log(`Time: ${runTs}`);
  log(`Mode: ${args.dryRun ? 'DRY RUN (no changes)' : 'LIVE'}`);
  if (args.agentFilter) log(`Agent filter: ${args.agentFilter}`);
  log(`Default chatType: ${args.chatType}`);
  log('');

  const deletedFiles = findDeletedFiles(OPENCLAW_DIR, args.agentFilter);
  log(`Found ${deletedFiles.length} deleted session file(s)`);
  log('');

  let restored = 0;
  let skipped = 0;

  const agentUpdates = {};

  for (const item of deletedFiles) {
    const parsedFile = parseDeletedTranscriptFile(item.deletedFile);
    if (!parsedFile) {
      log(`SKIP: ${item.deletedFile} - not a recognized deleted transcript`);
      skipped++;
      continue;
    }

    if (!agentUpdates[item.agentId]) {
      const sessionsJsonPath = path.join(item.sessionsDir, 'sessions.json');
      let sessionsData = {};
      if (fs.existsSync(sessionsJsonPath)) {
        try {
          sessionsData = JSON.parse(fs.readFileSync(sessionsJsonPath, 'utf-8'));
        } catch (err) {
          log(`ERROR: cannot parse ${sessionsJsonPath}: ${err.message}`);
          skipped++;
          continue;
        }
      }
      agentUpdates[item.agentId] = {
        sessionsDir: item.sessionsDir,
        sessionsJsonPath,
        sessionsData,
        additions: [],
        reservedFiles: new Set(),
        reservedKeys: new Set(),
      };
    }

    const agent = agentUpdates[item.agentId];

    const conflictingKey = findSessionIdKey(agent.sessionsData, parsedFile.sessionId);

    if (conflictingKey) {
      log(`SKIP: ${item.deletedFile} - sessionId ${parsedFile.sessionId} already in sessions.json under key "${conflictingKey}"`);
      skipped++;
      continue;
    }

    const originalFile = chooseAvailableFile(item.sessionsDir, parsedFile.originalFile, agent.reservedFiles);
    const originalPath = path.join(item.sessionsDir, originalFile);
    const sessionId = stripJsonl(originalFile);
    const sessionKey = chooseSessionKey(item.agentId, sessionId, agent.sessionsData, agent.reservedKeys);

    const stat = fs.statSync(item.fullPath);
    const jsonlTs = readLastJsonlTimestamp(item.fullPath);
    const updatedAt = jsonlTs ?? Math.floor(stat.mtimeMs);

    agent.additions.push({
      sessionKey,
      sessionId,
      originalFile,
      originalPath,
      deletedFullPath: item.fullPath,
      deletedFile: item.deletedFile,
      updatedAt,
      updatedAtSource: jsonlTs ? 'jsonl' : 'mtime',
    });

    log(`PLAN: ${item.deletedFile} -> ${originalFile} (key: ${sessionKey}, updatedAt from ${jsonlTs ? 'jsonl' : 'mtime'})`);
  }

  log('');

  for (const [agentId, agent] of Object.entries(agentUpdates)) {
    if (agent.additions.length === 0) continue;

    log(`--- Agent: ${agentId} (${agent.additions.length} addition(s)) ---`);

    let backupDir = null;
    if (!args.dryRun) {
      try {
        backupDir = backupSessionsDir(agent.sessionsDir, runTs);
        log(`BACKUP: ${backupDir}`);
      } catch (err) {
        log(`ERROR: backup failed for ${agent.sessionsDir}: ${err.message} - skipping this agent`);
        skipped += agent.additions.length;
        continue;
      }
    } else {
      log(`[DRY RUN] would backup: ${agent.sessionsDir} -> ${agent.sessionsDir}.backup-${runTs}`);
    }

    const completedRenames = [];
    let aborted = false;

    for (const a of agent.additions) {
      if (args.dryRun) {
        log(`[DRY RUN] rename: ${a.deletedFile} -> ${a.originalFile}`);
      } else {
        try {
          fs.renameSync(a.deletedFullPath, a.originalPath);
          completedRenames.push(a);
          log(`RENAMED: ${a.deletedFile} -> ${a.originalFile}`);
        } catch (err) {
          log(`ERROR: rename failed ${a.deletedFile} -> ${a.originalFile}: ${err.message}`);
          aborted = true;
          break;
        }
      }

      addSessionEntry(agent.sessionsData, a.sessionKey, buildSessionEntry(a, args.chatType));
    }

    if (aborted && !args.dryRun) {
      rollbackAgentChanges(agent, completedRenames, backupDir, log);
      skipped += agent.additions.length;
      continue;
    }

    if (args.dryRun) {
      log(`[DRY RUN] update: ${agent.sessionsJsonPath} (+${agent.additions.length} entries)`);
    } else {
      try {
        fs.writeFileSync(agent.sessionsJsonPath, JSON.stringify(agent.sessionsData, null, 2));
        log(`UPDATED: ${agent.sessionsJsonPath} (+${agent.additions.length} entries)`);
      } catch (err) {
        log(`ERROR: failed to write sessions.json: ${err.message} (full backup at ${backupDir})`);
        rollbackAgentChanges(agent, completedRenames, backupDir, log);
        skipped += agent.additions.length;
        continue;
      }
    }

    restored += agent.additions.length;
  }

  log('');
  log('=== Summary ===');
  log(`Restored: ${restored}`);
  log(`Skipped: ${skipped}`);
  log(`Total: ${deletedFiles.length}`);

  if (args.dryRun) {
    log('\nRun with --yes to apply changes.');
  }

  try {
    const logDir = path.join(OPENCLAW_DIR, '.restore-logs');
    fs.mkdirSync(logDir, { recursive: true });
    const logPath = path.join(logDir, `restore-${runTs}${args.dryRun ? '.dryrun' : ''}.log`);
    fs.writeFileSync(logPath, logLines.join('\n') + '\n');
    console.log(`\nLog written: ${logPath}`);
  } catch (err) {
    console.error(`WARN: failed to write log file: ${err.message}`);
  }
}

main();
