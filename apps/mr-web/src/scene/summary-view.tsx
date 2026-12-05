import type { AgentOutput } from '@moxia/protocol';
import { Button } from '@moxia/ui/components/button';

/**
 * The summary panel's content (spec 0009): the text as it streams, line breaks kept, in a
 * fixed-height area that scrolls, so the panel does not grow while text arrives. `output`
 * is null between the request and the agent's first output.
 */
export function SummaryView({
  output,
  onClose,
}: {
  output: AgentOutput | null;
  onClose: () => void;
}) {
  const status =
    output === null || output.status === 'streaming'
      ? 'まとめています…'
      : output.status === 'error'
        ? '要約できませんでした'
        : null;
  return (
    <div className="flex flex-col gap-3 bg-card p-5 text-card-foreground">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">要約</h2>
        <Button variant="outline" onClick={onClose}>
          閉じる
        </Button>
      </div>
      {status !== null && <p className="text-sm text-muted-foreground">{status}</p>}
      <div
        data-summary-text
        className="h-[360px] overflow-y-auto text-base leading-relaxed whitespace-pre-wrap"
      >
        {output?.text ?? ''}
      </div>
    </div>
  );
}
