#!/usr/bin/env zx

import './setup-zx-shell.mjs';

/**
 * dev-local-openclaw.mjs
 *
 * One-shot local dev launcher for ClawX + openclaw co-development:
 *   1. Resolves the local openclaw directory (CLAWX_OPENCLAW_LOCAL_DIR or ../openclaw)
 *   2. Runs `pnpm build` inside openclaw to compile the latest source
 *   3. Starts `pnpm dev` in ClawX with CLAWX_OPENCLAW_LOCAL_DIR pointing at it
 *
 * Usage:
 *   pnpm dev:local:rebuild
 *
 * Or with an explicit openclaw path:
 *   CLAWX_OPENCLAW_LOCAL_DIR=/path/to/openclaw pnpm dev:local:rebuild
 */

import 'zx/globals';
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

const CLAWX_ROOT = path.resolve(__dirname, '..');

// Resolve openclaw dir: env var → sibling ../openclaw → error
const rawLocalDir = process.env.CLAWX_OPENCLAW_LOCAL_DIR?.trim();
const openclawDir = rawLocalDir
  ? resolve(rawLocalDir)
  : resolve(CLAWX_ROOT, '..', 'openclaw');

if (!existsSync(openclawDir)) {
  echo`❌ openclaw directory not found: ${openclawDir}`;
  echo`   Set CLAWX_OPENCLAW_LOCAL_DIR to your local openclaw checkout, e.g.:`;
  echo`   CLAWX_OPENCLAW_LOCAL_DIR=/path/to/openclaw pnpm dev:local:rebuild`;
  process.exit(1);
}

const openclawPkg = join(openclawDir, 'package.json');
if (!existsSync(openclawPkg)) {
  echo`❌ ${openclawDir} does not look like an openclaw workspace (no package.json)`;
  process.exit(1);
}

const skipBuild = argv['skip-build'] || argv['s'];

echo``;
echo`🔧 openclaw dir : ${openclawDir}`;
echo`📦 ClawX dir    : ${CLAWX_ROOT}`;
if (skipBuild) echo`⏩ --skip-build: skipping openclaw build`;
echo``;

// Step 1: build openclaw (gateway code + control UI)
if (!skipBuild) {
  echo`━━━ Step 1/2: building openclaw ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`;
  await within(async () => {
    cd(openclawDir);
    await $`pnpm build`;
    await $`pnpm ui:build`;
  });
}

// Verify required output files exist
const requiredFiles = ['openclaw.mjs', join('dist', 'entry.js'), join('dist', 'control-ui', 'index.html')];
const missing = requiredFiles.filter((f) => !existsSync(join(openclawDir, f)));
if (missing.length > 0) {
  echo`❌ openclaw build output files are missing:`;
  for (const f of missing) echo`   ${f}`;
  if (skipBuild) echo`   Tip: run without --skip-build to rebuild first`;
  process.exit(1);
}

// Step 2: start ClawX dev
echo``;
echo`━━━ Step 2/2: starting ClawX dev ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`;
echo`   CLAWX_OPENCLAW_LOCAL_DIR=${openclawDir}`;
echo``;
await within(async () => {
  cd(CLAWX_ROOT);
  // Pass the env var explicitly in the shell command so it's inherited by
  // Vite and all grandchild processes (including the Electron main process).
  await $`CLAWX_OPENCLAW_LOCAL_DIR=${openclawDir} pnpm dev`;
});
