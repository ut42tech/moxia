import type { CaptionLine } from './window-content';

/**
 * The window's captions page (spec 0010): each person's latest caption with their name, an
 * interim one dimmed. Drawn only (ADR 0030), like the summary.
 */
export function CaptionsPage({ captions }: { captions: CaptionLine[] }) {
  return (
    <div className="flex flex-col gap-4 bg-card p-5 text-card-foreground">
      {captions.length === 0 && (
        <p className="text-sm text-muted-foreground">いま話している人はいません</p>
      )}
      {captions.map((c, i) => (
        <div key={i} className="flex flex-col gap-1">
          <p className="text-sm font-semibold text-muted-foreground">{c.name}</p>
          <p
            data-caption-text
            className={`text-base leading-relaxed whitespace-pre-wrap ${c.final ? '' : 'opacity-70'}`}
          >
            {c.text}
          </p>
        </div>
      ))}
    </div>
  );
}
