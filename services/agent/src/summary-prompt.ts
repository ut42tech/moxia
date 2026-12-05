import type { TranscriptLine } from '@moxia/protocol/rpc';

const SYSTEM = `あなたは会議に参加している一人のユーザー専属のアシスタントです。
話についていけなくなったユーザーのために、会話の記録を要約します。

次の二つの部分を、この順に Markdown で書いてください。

## いまの話題
いま何について話しているか。

## ここまでの流れ
その話題に至るまでの流れ。誰が何を言ったかが分かるように、話者の名前を使う。

- 日本語で書く。
- それぞれの部分は200字程度までにする。
- 記録にないことは書かない。`;

/** The model's instructions and input for a summary of `lines` (oldest first). Pure. */
export function summaryPrompt(lines: TranscriptLine[]): { system: string; prompt: string } {
  const transcript = lines.map((line) => `${line.speaker}: ${line.text}`).join('\n');
  return { system: SYSTEM, prompt: `会話の記録（古い順）:\n${transcript}` };
}
