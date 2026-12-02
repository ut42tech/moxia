import { Button } from '@moxia/ui/components/button';
import { useEffect, useRef } from 'react';

/**
 * The IWSDK scene's container. The scene is started once, when the page first mounts.
 * 「ルーム一覧へ」 leaves it; the World cannot be stopped, so the app reloads the page.
 */
export function ScenePage({
  start,
  onLeave,
}: {
  start: (container: HTMLDivElement) => Promise<void>;
  onLeave: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !container.current) return;
    started.current = true;
    start(container.current).catch((error: unknown) => {
      console.error('The scene did not start', error);
    });
  }, [start]);

  return (
    <>
      <Button variant="outline" className="fixed top-2 right-2 z-10" onClick={onLeave}>
        ルーム一覧へ
      </Button>
      <div ref={container} />
    </>
  );
}
