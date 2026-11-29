import { useEffect, useRef } from 'react';

/** The IWSDK scene's container. The scene is started once, when the page first mounts. */
export function ScenePage({ start }: { start: (container: HTMLDivElement) => Promise<void> }) {
  const container = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !container.current) return;
    started.current = true;
    start(container.current).catch((error: unknown) => {
      console.error('The scene did not start', error);
    });
  }, [start]);

  return <div ref={container} />;
}
