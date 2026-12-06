import { useEffect, useState } from 'react';
import type { GalleryItem } from '../room/gallery';
import { galleryGrid, GRID } from './gallery-grid';
import { drawnText, slotText } from './gallery-text';

function Picture({ imageId, url, height }: { imageId: string; url: Props['url']; height: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    url(imageId).then(
      (got) => live && setSrc(got),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [imageId, url]);
  return src === null ? (
    <div className="w-full rounded-lg bg-muted" style={{ height }} />
  ) : (
    <img src={src} alt="" className="w-full rounded-lg object-cover" style={{ height }} />
  );
}

interface Props {
  items: GalleryItem[];
  /** The page's width in CSS px; the grid follows it. */
  width: number;
  url: (imageId: string) => Promise<string>;
}

/**
 * The user window's Images page (spec 0011): the gallery as a grid, each cell at the place
 * `galleryGrid` gives, so the window's UIKit Share buttons sit over the empty place left at
 * each cell's bottom right. Drawn only (ADR 0030): no buttons here.
 */
export function ImagesPage({ items, width, url }: Props) {
  const grid = galleryGrid(width);
  if (items.length === 0) {
    return (
      <p className="bg-card p-5 text-base text-muted-foreground">
        まだ画像はありません。Draw で描けます
      </p>
    );
  }
  return (
    <div className="relative bg-card" style={{ width, height: grid.height(items.length) }}>
      {items.map((item, index) => {
        const { x, y } = grid.at(index);
        const text = slotText(item);
        return (
          <div
            key={item.key}
            data-gallery-cell
            className="absolute flex flex-col"
            style={{ left: `${x}px`, top: `${y}px`, width: grid.cellWidth }}
          >
            {text === null && item.imageId !== null ? (
              <Picture imageId={item.imageId} url={url} height={grid.imageHeight} />
            ) : (
              <div
                className="flex w-full items-center justify-center rounded-lg bg-muted p-3 text-center text-sm text-muted-foreground"
                style={{ height: grid.imageHeight }}
              >
                {text}
              </div>
            )}
            <span
              className="truncate text-sm leading-none text-muted-foreground"
              style={{ height: GRID.label, paddingTop: 8 }}
            >
              {drawnText(item)}
            </span>
          </div>
        );
      })}
    </div>
  );
}
