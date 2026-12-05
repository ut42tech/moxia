import { expect, test } from 'vite-plus/test';
import { summaryPrompt } from './summary-prompt';

const lines = [
  { speaker: '上原', startedAt: 1000, text: '発表の順番を決めよう' },
  { speaker: '瀬戸崎', startedAt: 2000, text: 'デモを先にしましょう' },
];

test('the prompt lists the lines as speaker: text, in order', () => {
  const { prompt } = summaryPrompt(lines);
  const first = prompt.indexOf('上原: 発表の順番を決めよう');
  const second = prompt.indexOf('瀬戸崎: デモを先にしましょう');
  expect(first).toBeGreaterThanOrEqual(0);
  expect(second).toBeGreaterThan(first);
});

test('the system text asks for the two parts in Markdown', () => {
  const { system } = summaryPrompt(lines);
  expect(system).toContain('いまの話題');
  expect(system).toContain('ここまでの流れ');
  expect(system.indexOf('いまの話題')).toBeLessThan(system.indexOf('ここまでの流れ'));
  expect(system).toContain('Markdown');
});
