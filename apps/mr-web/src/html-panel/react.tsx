import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { HtmlContent } from './html-content';

/** A React tree rendered into drawn HTML. */
export interface PanelRender {
  /** Renders `node` in place of the current tree. */
  update(node: ReactNode): void;
  /** Unmounts the tree; the content itself stays (dispose it separately). */
  unmount(): void;
}

/** Renders `node` into `content.element` with its own React root. */
export function renderInto(content: HtmlContent, node: ReactNode): PanelRender {
  const root = createRoot(content.element);
  root.render(node);
  return {
    update: (next) => root.render(next),
    unmount: () => root.unmount(),
  };
}
