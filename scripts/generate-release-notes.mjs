#!/usr/bin/env node

/**
 * Extract the latest version section from CHANGELOG.md
 * and write it to release-notes.md for electron-builder.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const changelogPath = join(root, 'CHANGELOG.md');
const outputPath = join(root, 'release-notes.md');
const versionHeadingPattern = /^## v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)? \(\d{4}-\d{2}-\d{2}\)$/;
const looseVersionHeadingPattern = /^## v/;

export function extractLatestVersionSection(content) {
  const lines = content.split('\n').map(l => l.replace(/\r$/, ''));

  const versionHeadings = lines
    .map((line, index) => ({ line, lineNumber: index + 1 }))
    .filter(({ line }) => looseVersionHeadingPattern.test(line));

  if (versionHeadings.length === 0) {
    throw new Error('No version heading found in CHANGELOG.md');
  }

  const invalidHeadings = versionHeadings.filter(
    ({ line }) => !versionHeadingPattern.test(line)
  );
  if (invalidHeadings.length > 0) {
    const formatted = invalidHeadings
      .map(({ line, lineNumber }) => `line ${lineNumber}: ${line}`)
      .join('\n');
    throw new Error(
      [
        'CHANGELOG.md version headings must include release dates.',
        'Expected format: ## v{x.y.z} (YYYY-MM-DD)',
        formatted,
      ].join('\n')
    );
  }

  const firstVersionIdx = versionHeadings[0].lineNumber - 1;
  let endIdx = lines.length;
  for (let i = firstVersionIdx + 1; i < lines.length; i++) {
    if (looseVersionHeadingPattern.test(lines[i])) {
      endIdx = i;
      break;
    }
  }

  return {
    section: lines.slice(firstVersionIdx, endIdx).join('\n').trimEnd() + '\n',
    startLine: firstVersionIdx + 1,
    endLine: endIdx,
  };
}

export function generateReleaseNotes() {
  const content = readFileSync(changelogPath, 'utf-8');
  const result = extractLatestVersionSection(content);
  writeFileSync(outputPath, result.section, 'utf-8');
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = generateReleaseNotes();
    console.log(`Generated release-notes.md from CHANGELOG.md (version section: lines ${result.startLine}-${result.endLine})`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
