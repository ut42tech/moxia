import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { HtmlPanel } from './html-panel';

/** A React tree rendered into a panel. */
export interface PanelRender {
  /** Renders `node` in place of the current tree. */
  update(node: ReactNode): void;
  /** Unmounts the tree; the panel itself stays (dispose it separately). */
  unmount(): void;
}

/** Renders `node` into `panel.content` with its own React root. */
export function renderInto(panel: HtmlPanel, node: ReactNode): PanelRender {
  const root = createRoot(panel.content);
  root.render(node);
  return {
    update: (next) => root.render(next),
    unmount: () => root.unmount(),
  };
}
