import { Button } from '@moxia/ui/components/button';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { MixedRealityEntry } from '../scene/mixed-reality-entry';

/**
 * The IWSDK scene's container. The scene is started once, when the page first mounts, and
 * gives back how to enter mixed reality from the page (spec 0006). 「ルーム一覧へ」 leaves
 * it; the World cannot be stopped, so the app reloads the page.
 */
export function ScenePage({
  start,
  onLeave,
}: {
  start: (container: HTMLDivElement) => Promise<MixedRealityEntry>;
  onLeave: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const [entry, setEntry] = useState<MixedRealityEntry | null>(null);
  const subscribe = useCallback(
    (listener: () => void) => entry?.subscribe(listener) ?? (() => {}),
    [entry],
  );
  const active = useSyncExternalStore(subscribe, () => entry?.active ?? false);

  useEffect(() => {
    if (started.current || !container.current) return;
    started.current = true;
    start(container.current).then(setEntry, (error: unknown) => {
      console.error('The scene did not start', error);
    });
  }, [start]);

  return (
    <>
      <div className="fixed top-2 right-2 z-10 flex items-center gap-2">
        {entry !== null && !entry.supported && (
          <span className="rounded bg-background/80 px-2 py-1 text-sm text-muted-foreground">
            このブラウザではMRに入れません
          </span>
        )}
        {entry?.supported && !active && <Button onClick={() => entry.enter()}>MRに入る</Button>}
        <Button variant="outline" onClick={onLeave}>
          ルーム一覧へ
        </Button>
      </div>
      <div ref={container} />
    </>
  );
}
