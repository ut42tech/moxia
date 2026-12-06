import { expect, test } from 'vite-plus/test';
import { imagePrompt } from './image-prompt';

test('the prompt has the latest lines with their speakers, oldest first', () => {
  const { prompt } = imagePrompt([
    { speaker: '上原', startedAt: 1, text: '未来の学校は' },
    { speaker: '瀬戸崎', startedAt: 2, text: '森の中に教室がある' },
  ]);
  expect(prompt).toContain('上原: 未来の学校は\n瀬戸崎: 森の中に教室がある');
});

test('the instructions ask for one picture of what is discussed now, without text in it', () => {
  const { system } = imagePrompt([]);
  expect(system).toContain('いま話している');
  expect(system).toContain('1枚');
  expect(system).toContain('文字を入れない');
  expect(system).toContain('1段落');
});
