import type { TranscriptLine } from '@moxia/protocol/rpc';

const SYSTEM = `あなたは会議に参加している一人のユーザー専属のアシスタントです。
会話の記録を読み、いま話しているアイデアを1枚の絵にするための、画像生成モデルへの指示を書きます。

- いま話しているアイデアを、見ればすぐ分かる1枚の絵として具体的に描写する。
- 絵の中に文字を入れないように指示する。
- 指示は日本語で1段落にする。前置きや説明は書かない。
- 記録にないことを足さない。`;

/** The model's instructions and input for the image prompt of `lines` (oldest first). Pure. */
export function imagePrompt(lines: TranscriptLine[]): { system: string; prompt: string } {
  const transcript = lines.map((line) => `${line.speaker}: ${line.text}`).join('\n');
  return { system: SYSTEM, prompt: `会話の記録（古い順）:\n${transcript}` };
}
