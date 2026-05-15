import { describe, expect, it } from 'vitest';

import { extractLatestVersionSection } from '../../scripts/generate-release-notes.mjs';

describe('generate release notes', () => {
  it('extracts the latest dated changelog section', () => {
    const result = extractLatestVersionSection(
      [
        '# 更新日志',
        '',
        '## v1.2.0 (2026-05-15)',
        '',
        '最新版本说明',
        '',
        '### 新功能',
        '',
        '- 支持发布日期展示',
        '',
        '## v1.1.0 (2026-05-10)',
        '',
        '旧版本说明',
      ].join('\n')
    );

    expect(result.section).toContain('## v1.2.0 (2026-05-15)');
    expect(result.section).toContain('- 支持发布日期展示');
    expect(result.section).not.toContain('## v1.1.0');
  });

  it('rejects version headings without release dates', () => {
    expect(() =>
      extractLatestVersionSection(
        [
          '# 更新日志',
          '',
          '## v1.2.0',
          '',
          '缺少日期',
        ].join('\n')
      )
    ).toThrow('Expected format: ## v{x.y.z} (YYYY-MM-DD)');
  });
});
