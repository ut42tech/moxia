import type { SummaryOutput } from '@moxia/protocol';

/**
 * The user window's Summary page (spec 0009, 0010): a status line while it is written or
 * when it failed, and the text as it streams, line breaks kept, at its natural height. It is
 * drawn only (ADR 0030): the HTML element it is in scrolls it, and the window's controls are
 * UIKit. `output` is null before any request and between a request and the agent's first
 * output, so whether one is waiting is `pending`, not inferred from `output`; before any
 * request the page says how to ask.
 */
export function SummaryView({
  output,
  pending,
}: {
  output: SummaryOutput | null;
  pending: boolean;
}) {
  const status = pending
    ? 'まとめています…'
    : output === null
      ? 'まだ要約していません。要約ボタンを押すと、ここまでの会話をまとめます。'
      : output.status === 'error'
        ? '要約できませんでした'
        : null;
  return (
    <div className="flex flex-col gap-3 bg-card p-5 text-card-foreground">
      {status !== null && <p className="text-sm text-muted-foreground">{status}</p>}
      <div data-summary-text className="text-base leading-relaxed whitespace-pre-wrap">
        {output?.text ?? ''}
      </div>
    </div>
  );
}
