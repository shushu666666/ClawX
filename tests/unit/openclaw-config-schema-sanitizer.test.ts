import { describe, expect, it } from 'vitest';
import { OpenClawSchema } from 'openclaw/plugin-sdk/config-schema';
import {
  type OpenClawConfigSchema,
  removeUnknownOpenClawConfigKeysWithSchema,
} from '@electron/utils/openclaw-config-schema-sanitizer';

describe('openclaw config schema sanitizer', () => {
  it('removes unknown keys reported by the official OpenClaw schema', () => {
    const config = {
      commands: { restart: true },
      agents: {
        list: [
          {
            id: 'main',
            name: 'Main',
            legacyRoleDescription: 'legacy role description',
            workspace: '~/.openclaw/workspace',
          },
        ],
      },
    };

    const result = removeUnknownOpenClawConfigKeysWithSchema(config, OpenClawSchema);

    expect(result).toEqual({
      modified: true,
      removedPaths: ['agents.list.0.legacyRoleDescription'],
    });
    expect(config.agents.list[0]).toEqual({
      id: 'main',
      name: 'Main',
      workspace: '~/.openclaw/workspace',
    });
  });

  it('removes top-level and nested unknown keys', () => {
    const config = {
      commands: { restart: true },
      unexpectedTopLevel: true,
      agents: {
        defaults: {
          model: { primary: 'openai/gpt-4' },
          unexpectedDefault: 'remove me',
        },
      },
    };

    const result = removeUnknownOpenClawConfigKeysWithSchema(config, OpenClawSchema);

    expect([...result.removedPaths].sort()).toEqual([
      'agents.defaults.unexpectedDefault',
      'unexpectedTopLevel',
    ]);
    expect(config).toEqual({
      commands: { restart: true },
      agents: {
        defaults: {
          model: { primary: 'openai/gpt-4' },
        },
      },
    });
  });

  it('removes unknown keys from multiple agents', () => {
    const config = {
      commands: { restart: true },
      agents: {
        list: [
          { id: 'main', legacyRoleDescription: 'remove main' },
          { id: 'support', legacyRoleDescription: 'remove support', name: 'Support' },
        ],
      },
    };

    const result = removeUnknownOpenClawConfigKeysWithSchema(config, OpenClawSchema);

    expect(result.removedPaths).toEqual([
      'agents.list.0.legacyRoleDescription',
      'agents.list.1.legacyRoleDescription',
    ]);
    expect(config.agents.list).toEqual([
      { id: 'main' },
      { id: 'support', name: 'Support' },
    ]);
  });

  it('does not delete fields for type or enum validation errors', () => {
    const config = {
      commands: { restart: true },
      logging: {
        level: 'not-a-real-level',
      },
    };

    const result = removeUnknownOpenClawConfigKeysWithSchema(config, OpenClawSchema);

    expect(result.modified).toBe(false);
    expect(result.removedPaths).toEqual([]);
    expect(config.logging.level).toBe('not-a-real-level');
  });

  it('loops until newly exposed unknown keys are removed', () => {
    const schema: OpenClawConfigSchema = {
      safeParse(input: unknown) {
        const config = input as { first?: unknown; second?: unknown };
        if ('first' in config) {
          return {
            success: false,
            error: {
              issues: [{ code: 'unrecognized_keys', keys: ['first'], path: [] }],
            },
          };
        }
        if ('second' in config) {
          return {
            success: false,
            error: {
              issues: [{ code: 'unrecognized_keys', keys: ['second'], path: [] }],
            },
          };
        }
        return { success: true };
      },
    };
    const config = { first: true, second: true };

    const result = removeUnknownOpenClawConfigKeysWithSchema(config, schema);

    expect(result).toEqual({
      modified: true,
      removedPaths: ['first', 'second'],
    });
    expect(config).toEqual({});
  });

  it('is idempotent when the config has no unknown keys', () => {
    const config = {
      commands: { restart: true },
      agents: {
        list: [{ id: 'main', name: 'Main' }],
      },
    };

    const first = removeUnknownOpenClawConfigKeysWithSchema(config, OpenClawSchema);
    const second = removeUnknownOpenClawConfigKeysWithSchema(config, OpenClawSchema);

    expect(first.modified).toBe(false);
    expect(second.modified).toBe(false);
    expect(config).toEqual({
      commands: { restart: true },
      agents: {
        list: [{ id: 'main', name: 'Main' }],
      },
    });
  });
});
