/**
 * Tests for openclaw.json config sanitization before Gateway start.
 *
 * These tests cover the ClawX compatibility cleanup subset of
 * sanitizeOpenClawConfig(). The official OpenClaw schema unknown-key pass
 * is covered separately in openclaw-config-schema-sanitizer.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, writeFile, readFile, rm, access } from 'fs/promises';
import { constants } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

let tempDir: string;
let configPath: string;

async function writeConfig(data: unknown): Promise<void> {
  await writeFile(configPath, JSON.stringify(data, null, 2), 'utf-8');
}

async function readConfig(): Promise<Record<string, unknown>> {
  const raw = await readFile(configPath, 'utf-8');
  return JSON.parse(raw);
}

/**
 * Standalone copy of the ClawX compatibility cleanup rules. It intentionally
 * does not run the official OpenClaw schema unknown-key pass.
 */
async function sanitizeConfig(
  filePath: string,
  bundledPlugins?: { all: string[]; enabledByDefault: string[] },
): Promise<boolean> {
  let raw: string;
  try {
    raw = await readFile(filePath, 'utf-8');
  } catch {
    return false;
  }

  const config = JSON.parse(raw) as Record<string, unknown>;
  let modified = false;
  const CORE_BUNDLED_PLUGIN_IDS = new Set(['acpx']);
  const BUILTIN_CHANNEL_IDS = new Set([
    'discord',
    'telegram',
    'whatsapp',
    'slack',
    'signal',
    'imessage',
    'matrix',
    'line',
    'msteams',
    'googlechat',
    'mattermost',
  ]);
  /** Non-throwing async existence check. */
  async function fileExists(p: string): Promise<boolean> {
    try {
      await access(p, constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }

  // Compatibility cleanup: remove legacy misplaced skills keys.
  const skills = config.skills;
  if (skills && typeof skills === 'object' && !Array.isArray(skills)) {
    const skillsObj = skills as Record<string, unknown>;
    const KNOWN_INVALID_SKILLS_ROOT_KEYS = ['enabled', 'disabled'];
    for (const key of KNOWN_INVALID_SKILLS_ROOT_KEYS) {
      if (key in skillsObj) {
        delete skillsObj[key];
        modified = true;
      }
    }
  }

  // Mirror: prune stale absolute plugin paths under plugins (array), plugins.load (array),
  // and plugins.load.paths (nested object shape).
  const plugins = config.plugins;
  if (plugins && typeof plugins === 'object' && !Array.isArray(plugins)) {
    const pluginsObj = plugins as Record<string, unknown>;
    if (Array.isArray(pluginsObj.load)) {
      const validLoad: unknown[] = [];
      for (const p of pluginsObj.load) {
        if (typeof p === 'string' && p.startsWith('/')) {
          if (p.includes('node_modules/openclaw/extensions') || !(await fileExists(p))) {
            modified = true;
          } else {
            validLoad.push(p);
          }
        } else {
          validLoad.push(p);
        }
      }
      if (modified) pluginsObj.load = validLoad;
    } else if (pluginsObj.load && typeof pluginsObj.load === 'object' && !Array.isArray(pluginsObj.load)) {
      const loadObj = pluginsObj.load as Record<string, unknown>;
      if (Array.isArray(loadObj.paths)) {
        const validPaths: unknown[] = [];
        const countBefore = loadObj.paths.length;
        for (const p of loadObj.paths) {
          if (typeof p === 'string' && p.startsWith('/')) {
            if (p.includes('node_modules/openclaw/extensions') || !(await fileExists(p))) {
              modified = true;
            } else {
              validPaths.push(p);
            }
          } else {
            validPaths.push(p);
          }
        }
        if (validPaths.length !== countBefore) {
          loadObj.paths = validPaths;
        }
      }
    }

    const allow = Array.isArray(pluginsObj.allow) ? [...pluginsObj.allow as string[]] : [];
    const entries = (
      pluginsObj.entries && typeof pluginsObj.entries === 'object' && !Array.isArray(pluginsObj.entries)
        ? { ...(pluginsObj.entries as Record<string, unknown>) }
        : {}
    ) as Record<string, unknown>;

    if ('whatsapp' in entries) {
      delete entries.whatsapp;
      pluginsObj.entries = entries;
      modified = true;
    }

    const configuredBuiltIns = new Set<string>();
    const channels = config.channels;
    if (channels && typeof channels === 'object' && !Array.isArray(channels)) {
      for (const [channelId, section] of Object.entries(channels as Record<string, Record<string, unknown>>)) {
        if (!BUILTIN_CHANNEL_IDS.has(channelId)) continue;
        if (!section || section.enabled === false) continue;
        if (Object.keys(section).length > 0) {
          configuredBuiltIns.add(channelId);
        }
      }
    }

    // Compatibility cleanup: exclude both built-in channels AND bundled
    // extension IDs from the "external" set. Only core bundled runtime
    // plugins and explicitly enabled bundled plugins are kept.
    const bundledAll = new Set(bundledPlugins?.all ?? []);
    const bundledEnabledByDefault = bundledPlugins?.enabledByDefault ?? [];

    const externalPluginIds = allow.filter(
      (id) => !BUILTIN_CHANNEL_IDS.has(id) && !bundledAll.has(id),
    );
    const nextAllow = [...externalPluginIds];
    if (externalPluginIds.length > 0) {
      for (const channelId of configuredBuiltIns) {
        if (!nextAllow.includes(channelId)) {
          nextAllow.push(channelId);
        }
      }
    }

    if (nextAllow.length > 0) {
      for (const pluginId of bundledEnabledByDefault) {
        if (!CORE_BUNDLED_PLUGIN_IDS.has(pluginId)) continue;
        if (!nextAllow.includes(pluginId)) {
          nextAllow.push(pluginId);
        }
      }

      for (const [pluginId, entry] of Object.entries(entries)) {
        if (!bundledAll.has(pluginId) || entry?.enabled !== true) continue;
        if (!nextAllow.includes(pluginId)) {
          nextAllow.push(pluginId);
        }
      }
    }

    if (JSON.stringify(nextAllow) !== JSON.stringify(allow)) {
      if (nextAllow.length > 0) {
        pluginsObj.allow = nextAllow;
      } else {
        delete pluginsObj.allow;
      }
      modified = true;
    }

    if (Array.isArray(pluginsObj.allow) && pluginsObj.allow.length === 0) {
      delete pluginsObj.allow;
      modified = true;
    }
    if (pluginsObj.entries && Object.keys(entries).length === 0) {
      delete pluginsObj.entries;
      modified = true;
    }
    const pluginKeysExcludingEnabled = Object.keys(pluginsObj).filter((key) => key !== 'enabled');
    if (pluginsObj.enabled === true && pluginKeysExcludingEnabled.length === 0) {
      delete pluginsObj.enabled;
      modified = true;
    }
    if (Object.keys(pluginsObj).length === 0) {
      delete config.plugins;
      modified = true;
    }
  }

  // Mirror: remove stale tools.web.search.kimi.apiKey when moonshot provider exists.
  const providers = ((config.models as Record<string, unknown> | undefined)?.providers as Record<string, unknown> | undefined) || {};
  if (providers.moonshot) {
    const tools = (config.tools as Record<string, unknown> | undefined) || {};
    const web = (tools.web as Record<string, unknown> | undefined) || {};
    const search = (web.search as Record<string, unknown> | undefined) || {};
    const kimi = (search.kimi as Record<string, unknown> | undefined) || {};
    if ('apiKey' in kimi) {
      delete kimi.apiKey;
      search.kimi = kimi;
      web.search = search;
      tools.web = web;
      config.tools = tools;
      modified = true;
    }
  }

  if (modified) {
    await writeFile(filePath, JSON.stringify(config, null, 2), 'utf-8');
  }
  return modified;
}

beforeEach(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'clawx-test-'));
  configPath = join(tempDir, 'openclaw.json');
});

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

describe('sanitizeOpenClawConfig compatibility cleanup', () => {
  it('removes skills.enabled at the root level of skills', async () => {
    await writeConfig({
      skills: {
        enabled: true,
        entries: {
          'my-skill': { enabled: true, apiKey: 'abc' },
        },
      },
      gateway: { mode: 'local' },
    });

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(true);

    const result = await readConfig();
    // Root-level "enabled" should be gone
    expect(result.skills).not.toHaveProperty('enabled');
    // entries[key].enabled must be preserved
    const skills = result.skills as Record<string, unknown>;
    const entries = skills.entries as Record<string, Record<string, unknown>>;
    expect(entries['my-skill'].enabled).toBe(true);
    expect(entries['my-skill'].apiKey).toBe('abc');
    // Other top-level sections are untouched
    expect(result.gateway).toEqual({ mode: 'local' });
  });

  it('removes skills.disabled at the root level of skills', async () => {
    await writeConfig({
      skills: {
        disabled: false,
        entries: { 'x': { enabled: false } },
      },
    });

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(true);

    const result = await readConfig();
    expect(result.skills).not.toHaveProperty('disabled');
    const skills = result.skills as Record<string, unknown>;
    const entries = skills.entries as Record<string, Record<string, unknown>>;
    expect(entries['x'].enabled).toBe(false);
  });

  it('removes both enabled and disabled when present together', async () => {
    await writeConfig({
      skills: {
        enabled: true,
        disabled: false,
        entries: { 'a': { enabled: true } },
        allowBundled: ['web-search'],
      },
    });

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(true);

    const result = await readConfig();
    const skills = result.skills as Record<string, unknown>;
    expect(skills).not.toHaveProperty('enabled');
    expect(skills).not.toHaveProperty('disabled');
    // Valid keys are preserved
    expect(skills.allowBundled).toEqual(['web-search']);
    expect(skills.entries).toBeDefined();
  });

  it('does nothing when config is already valid', async () => {
    const original = {
      skills: {
        entries: { 'my-skill': { enabled: true } },
        allowBundled: ['web-search'],
      },
    };
    await writeConfig(original);

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(false);

    const result = await readConfig();
    expect(result).toEqual(original);
  });

  it('leaves non-blocklisted keys to the schema sanitizer', async () => {
    // This standalone helper only covers ClawX compatibility rules. The
    // production schema sanitizer decides whether futureNewKey is valid.
    const original = {
      skills: {
        entries: { 'x': { enabled: true } },
        allowBundled: ['web-search'],
        load: { extraDirs: ['/my/dir'], watch: true },
        install: { preferBrew: false },
        limits: { maxSkillsInPrompt: 5 },
        futureNewKey: { some: 'value' },  // hypothetical future key
      },
    };
    await writeConfig(original);

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(false);

    const result = await readConfig();
    expect(result).toEqual(original);
  });

  it('handles config with no skills section', async () => {
    const original = { gateway: { mode: 'local' } };
    await writeConfig(original);

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(false);
  });

  it('handles empty config', async () => {
    await writeConfig({});

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(false);
  });

  it('returns false for missing config file', async () => {
    const modified = await sanitizeConfig(join(tempDir, 'nonexistent.json'));
    expect(modified).toBe(false);
  });

  it('handles skills being an array (no-op, no crash)', async () => {
    // Edge case: skills is not an object
    await writeConfig({ skills: ['something'] });

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(false);
  });

  it('preserves all other top-level config sections', async () => {
    await writeConfig({
      skills: { enabled: true, entries: {} },
      channels: { discord: { token: 'abc', enabled: true } },
      plugins: { entries: { customPlugin: { enabled: true } } },
      gateway: { mode: 'local', auth: { token: 'xyz' } },
      agents: { defaults: { model: { primary: 'gpt-4' } } },
      models: { providers: { openai: { baseUrl: 'https://api.openai.com' } } },
    });

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(true);

    const result = await readConfig();
    // skills.enabled removed
    expect(result.skills).not.toHaveProperty('enabled');
    // All other sections unchanged
    expect(result.channels).toEqual({ discord: { token: 'abc', enabled: true } });
    expect(result.plugins).toEqual({ entries: { customPlugin: { enabled: true } } });
    expect(result.gateway).toEqual({ mode: 'local', auth: { token: 'xyz' } });
    expect(result.agents).toEqual({ defaults: { model: { primary: 'gpt-4' } } });
  });

  it('removes tools.web.search.kimi.apiKey when moonshot provider exists', async () => {
    await writeConfig({
      models: {
        providers: {
          moonshot: { baseUrl: 'https://api.moonshot.cn/v1', api: 'openai-completions' },
        },
      },
      tools: {
        web: {
          search: {
            kimi: {
              apiKey: 'stale-inline-key',
              baseUrl: 'https://api.moonshot.cn/v1',
            },
          },
        },
      },
    });

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(true);

    const result = await readConfig();
    const kimi = ((((result.tools as Record<string, unknown>).web as Record<string, unknown>).search as Record<string, unknown>).kimi as Record<string, unknown>);
    expect(kimi).not.toHaveProperty('apiKey');
    expect(kimi.baseUrl).toBe('https://api.moonshot.cn/v1');
  });

  it('keeps tools.web.search.kimi.apiKey when moonshot provider is absent', async () => {
    const original = {
      models: {
        providers: {
          openrouter: { baseUrl: 'https://openrouter.ai/api/v1', api: 'openai-completions' },
        },
      },
      tools: {
        web: {
          search: {
            kimi: {
              apiKey: 'should-stay',
            },
          },
        },
      },
    };
    await writeConfig(original);

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(false);

    const result = await readConfig();
    expect(result).toEqual(original);
  });

  // ── plugins.load.paths regression tests (issue #607) ──────────

  it('removes stale absolute paths from plugins.load.paths', async () => {
    await writeConfig({
      plugins: {
        load: {
          paths: [
            '/nonexistent/path/to/some-plugin',
            '/another/missing/plugin/dir',
          ],
        },
        entries: { customPlugin: { enabled: true } },
      },
      gateway: { mode: 'local' },
    });

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(true);

    const result = await readConfig();
    const plugins = result.plugins as Record<string, unknown>;
    const load = plugins.load as Record<string, unknown>;
    expect(load.paths).toEqual([]);
    // Other plugin config is preserved
    expect(plugins.entries).toEqual({ customPlugin: { enabled: true } });
    // Other top-level sections untouched
    expect(result.gateway).toEqual({ mode: 'local' });
  });

  it('keeps configured built-in channels in plugins.allow when external plugins are enabled', async () => {
    await writeConfig({
      plugins: {
        enabled: true,
        allow: ['whatsapp', 'customPlugin'],
        entries: {
          whatsapp: { enabled: true },
          customPlugin: { enabled: true },
        },
      },
      channels: {
        discord: { enabled: true, token: 'abc' },
      },
    });

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(true);

    const result = await readConfig();
    expect(result.channels).toEqual({ discord: { enabled: true, token: 'abc' } });
    expect(result.plugins).toEqual({
      enabled: true,
      allow: ['customPlugin', 'discord'],
      entries: {
        customPlugin: { enabled: true },
      },
    });
  });

  it('removes bundled node_modules paths from plugins.load.paths', async () => {
    await writeConfig({
      plugins: {
        load: {
          paths: [
            '/home/user/.nvm/versions/node/v22.0.0/lib/node_modules/openclaw/extensions/some-plugin',
          ],
        },
      },
    });

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(true);

    const result = await readConfig();
    const plugins = result.plugins as Record<string, unknown>;
    const load = plugins.load as Record<string, unknown>;
    expect(load.paths).toEqual([]);
  });

  it('keeps valid existing paths in plugins.load.paths', async () => {
    // Use tempDir itself as a "valid" path that actually exists
    await writeConfig({
      plugins: {
        load: {
          paths: [
            tempDir,
            '/nonexistent/stale/plugin',
          ],
        },
      },
    });

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(true);

    const result = await readConfig();
    const plugins = result.plugins as Record<string, unknown>;
    const load = plugins.load as Record<string, unknown>;
    // tempDir exists so it should be preserved; nonexistent is pruned
    expect(load.paths).toEqual([tempDir]);
  });

  it('preserves non-absolute entries in plugins.load.paths', async () => {
    await writeConfig({
      plugins: {
        load: {
          paths: [
            'relative/plugin-path',
            './another-relative',
            '/nonexistent/absolute/path',
          ],
        },
      },
    });

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(true);

    const result = await readConfig();
    const plugins = result.plugins as Record<string, unknown>;
    const load = plugins.load as Record<string, unknown>;
    // Relative paths are preserved (only absolute paths are checked)
    expect(load.paths).toEqual(['relative/plugin-path', './another-relative']);
  });

  it('does nothing when plugins.load.paths contains only valid paths', async () => {
    const original = {
      plugins: {
        load: {
          paths: [tempDir],
          watch: true,
        },
        entries: { test: { enabled: true } },
      },
    };
    await writeConfig(original);

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(false);

    const result = await readConfig();
    expect(result).toEqual(original);
  });

  it('preserves other keys in plugins.load alongside paths pruning', async () => {
    await writeConfig({
      plugins: {
        load: {
          paths: ['/nonexistent/stale/path'],
          watch: true,
          extraDirs: ['/some/dir'],
        },
      },
    });

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(true);

    const result = await readConfig();
    const plugins = result.plugins as Record<string, unknown>;
    const load = plugins.load as Record<string, unknown>;
    expect(load.paths).toEqual([]);
    // Other load keys are preserved
    expect(load.watch).toBe(true);
    expect(load.extraDirs).toEqual(['/some/dir']);
  });

  it('handles plugins.load as empty object (no paths key)', async () => {
    const original = {
      plugins: {
        load: {},
      },
    };
    await writeConfig(original);

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(false);
  });

  it('handles plugins.load.paths as empty array', async () => {
    const original = {
      plugins: {
        load: { paths: [] },
      },
    };
    await writeConfig(original);

    const modified = await sanitizeConfig(configPath);
    expect(modified).toBe(false);
  });

  // ── bundled plugin allowlist tests ──────────────

  it('keeps only core enabledByDefault bundled plugins in plugins.allow when allowlist is non-empty', async () => {
    await writeConfig({
      plugins: {
        allow: ['customPlugin', 'device-pair', 'browser'],
        entries: { customPlugin: { enabled: true } },
      },
    });

    const bundled = {
      all: ['acpx', 'device-pair', 'browser', 'openai', 'diffs'],
      enabledByDefault: ['acpx', 'device-pair', 'browser', 'openai'],
    };

    const modified = await sanitizeConfig(configPath, bundled);
    expect(modified).toBe(true);

    const result = await readConfig();
    const plugins = result.plugins as Record<string, unknown>;
    const allow = plugins.allow as string[];
    expect(allow).toContain('customPlugin');
    expect(allow).toContain('acpx');
    expect(allow).not.toContain('device-pair');
    expect(allow).not.toContain('browser');
    expect(allow).not.toContain('openai');
    // 'diffs' is bundled but NOT enabledByDefault — should not be added
    expect(allow).not.toContain('diffs');
  });

  it('removes stale bundled plugin IDs from allowlist on upgrade', async () => {
    // Simulate: previous version had 'old-bundled' as enabledByDefault,
    // new version still has it bundled but no longer enabledByDefault.
    // Also 'unknown-plugin' is not in bundled.all — it could be a
    // user-installed third-party plugin, so it must be preserved.
    await writeConfig({
      plugins: {
        allow: ['customPlugin', 'unknown-plugin', 'old-bundled', 'browser'],
      },
    });

    const bundled = {
      all: ['acpx', 'device-pair', 'browser', 'old-bundled'],  // old-bundled still bundled
      enabledByDefault: ['acpx', 'device-pair', 'browser'],      // but no longer enabledByDefault
    };

    const modified = await sanitizeConfig(configPath, bundled);
    expect(modified).toBe(true);

    const result = await readConfig();
    const plugins = result.plugins as Record<string, unknown>;
    const allow = plugins.allow as string[];
    expect(allow).toContain('customPlugin');      // external — preserved
    expect(allow).toContain('unknown-plugin');    // not bundled — treated as external, preserved
    expect(allow).toContain('acpx');              // core bundled runtime — preserved
    expect(allow).not.toContain('device-pair');   // bundled defaults stay out unless explicitly enabled
    expect(allow).not.toContain('browser');       // bundled browser/provider ids stay out
    expect(allow).not.toContain('old-bundled');   // bundled but demoted — removed
  });

  it('removes demoted bundled plugin from allowlist when no longer enabledByDefault', async () => {
    // Simulate: 'diffs' was enabledByDefault in v1, demoted to opt-in in v2
    await writeConfig({
      plugins: {
        allow: ['customPlugin', 'diffs', 'device-pair'],
      },
    });

    const bundled = {
      all: ['acpx', 'device-pair', 'diffs', 'openai'],
      enabledByDefault: ['acpx', 'device-pair', 'openai'],  // diffs no longer enabledByDefault
    };

    const modified = await sanitizeConfig(configPath, bundled);
    expect(modified).toBe(true);

    const result = await readConfig();
    const plugins = result.plugins as Record<string, unknown>;
    const allow = plugins.allow as string[];
    expect(allow).toContain('customPlugin');
    expect(allow).toContain('acpx');
    expect(allow).not.toContain('device-pair');
    expect(allow).not.toContain('openai');
    expect(allow).not.toContain('diffs');  // demoted — removed
  });

  it('keeps bundled plugin IDs that are explicitly enabled in plugins.entries', async () => {
    await writeConfig({
      plugins: {
        allow: ['customPlugin', 'device-pair'],
        entries: {
          customPlugin: { enabled: true },
          'device-pair': { enabled: true },
        },
      },
    });

    const bundled = {
      all: ['device-pair', 'browser'],
      enabledByDefault: ['device-pair', 'browser'],
    };

    const modified = await sanitizeConfig(configPath, bundled);
    expect(modified).toBe(false);

    const result = await readConfig();
    const plugins = result.plugins as Record<string, unknown>;
    const allow = plugins.allow as string[];
    expect(allow).toEqual(['customPlugin', 'device-pair']);
  });

  it('does not add enabledByDefault plugins when allowlist is empty (no external plugins)', async () => {
    // When no external plugins exist, allowlist should be dropped entirely
    await writeConfig({
      plugins: {
        allow: ['whatsapp'],  // built-in channel only
      },
    });

    const bundled = {
      all: ['acpx', 'browser', 'openai'],
      enabledByDefault: ['acpx', 'browser', 'openai'],
    };

    const modified = await sanitizeConfig(configPath, bundled);
    expect(modified).toBe(true);

    const result = await readConfig();
    // plugins.allow should be removed (only built-in, no external plugins)
    expect(result.plugins).toBeUndefined();
  });

  it('does not modify config when no bundled plugins and no allowlist', async () => {
    const original = {
      gateway: { mode: 'local' },
    };
    await writeConfig(original);

    const modified = await sanitizeConfig(configPath, { all: ['browser'], enabledByDefault: ['browser'] });
    expect(modified).toBe(false);
  });
});
