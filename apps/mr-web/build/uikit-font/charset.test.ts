// @vitest-environment node
import { describe, expect, test } from 'vite-plus/test';
import { collectCharset } from './charset';

const ASCII = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)).join('');

const uiStrings = `
// 注釈は文字に入らない
/** 説明も入らない */
const 識別子 = 1;
export const UI = {
  title: '要約',
  quoted: "字幕",
  shared: (name: string) => \`\${name}さんが共有\`,
} as const;
`;

const statusTexts = "export const PANEL = { a: '接続' };";

const uikitml = `
<!-- 註のコメント -->
<style>
  .label { font-size: 34px; }
</style>
<div id="root">
  <span class="label">手元へ</span>
  <AppWindow width="40" height="40"></AppWindow>
</div>
`;

describe('collectCharset', () => {
  const charset = collectCharset({ modules: [uiStrings, statusTexts], uikitml: [uikitml] });

  test('has every printable ASCII character', () => {
    for (const ch of ASCII) expect(charset).toContain(ch);
  });

  test('has each character of a string literal', () => {
    for (const ch of '要約字幕') expect(charset).toContain(ch);
  });

  test("has a template literal's static parts", () => {
    for (const ch of 'さんが共有') expect(charset).toContain(ch);
  });

  test('has the string literals of every module', () => {
    for (const ch of '接続') expect(charset).toContain(ch);
  });

  test('has the text of a .uikitml document', () => {
    for (const ch of '手元へ') expect(charset).toContain(ch);
  });

  test('leaves out identifiers and comments', () => {
    for (const ch of '識別注釈説明註') expect(charset).not.toContain(ch);
  });

  test('is sorted with no repeats and no control characters', () => {
    const chars = Array.from(charset);
    expect(new Set(chars).size).toBe(chars.length);
    expect(chars).toEqual([...chars].sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!));
    expect(charset).not.toMatch(/[\n\t\r]/);
  });

  test('fails on a .uikitml document it cannot parse', () => {
    expect(() => collectCharset({ modules: [''], uikitml: ['<div><span>'] })).toThrow(/uikitml/);
  });
});
