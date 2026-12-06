import { Button } from '@moxia/ui/components/button';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { SceneControls } from '../scene/scene-controls';
import { ImagesSection } from './images-section';

/**
 * The IWSDK scene's container. The scene is started once, when the page first mounts, and
 * gives back how to enter mixed reality from the page (spec 0006) and how to ask for a
 * summary (spec 0009) or a picture (spec 0011). 「ルーム一覧へ」 leaves it; the World cannot be stopped, so the app
 * reloads the page.
 */
export function ScenePage({
  start,
  onLeave,
}: {
  start: (container: HTMLDivElement) => Promise<SceneControls>;
  onLeave: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const [controls, setControls] = useState<SceneControls | null>(null);
  const entry = controls?.entry ?? null;
  const summary = controls?.summary ?? null;
  const subscribeEntry = useCallback(
    (listener: () => void) => entry?.subscribe(listener) ?? (() => {}),
    [entry],
  );
  const subscribeSummary = useCallback(
    (listener: () => void) => summary?.subscribe(listener) ?? (() => {}),
    [summary],
  );
  const active = useSyncExternalStore(subscribeEntry, () => entry?.active ?? false);
  const busy = useSyncExternalStore(subscribeSummary, () => summary?.busy ?? false);
  const needsFlag = useSyncExternalStore(subscribeSummary, () => summary?.needsFlag ?? false);

  useEffect(() => {
    if (started.current || !container.current) return;
    started.current = true;
    start(container.current).then(setControls, (error: unknown) => {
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
        {needsFlag && (
          <span className="rounded bg-background/80 px-2 py-1 text-sm text-muted-foreground">
            要約には Quest Browser の WebXR experiments フラグが必要です
          </span>
        )}
        {summary !== null && (
          <Button
            variant="secondary"
            disabled={busy || needsFlag}
            onClick={() => summary.request()}
          >
            要約
          </Button>
        )}
        {controls !== null && <ImagesSection images={controls.images} />}
        {entry?.supported && !active && <Button onClick={() => entry.enter()}>MRに入る</Button>}
        <Button variant="outline" onClick={onLeave}>
          ルーム一覧へ
        </Button>
      </div>
      <div ref={container} />
    </>
  );
}
