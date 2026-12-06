import { Button } from '@moxia/ui/components/button';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { GalleryItem } from '../room/gallery';
import type { PanelState } from '../room/panels';
import { drawnText, sharedByText, slotText } from '../scene/gallery-text';
import type { ImagesControl } from '../scene/images-control';

/** What the room page uses of `ImagesControl`; tests pass a stand-in. */
export type ImagesView = Pick<
  ImagesControl,
  | 'version'
  | 'items'
  | 'panels'
  | 'hasMore'
  | 'draw'
  | 'share'
  | 'deletePanel'
  | 'loadMore'
  | 'url'
  | 'subscribe'
>;

/** A picture by its id, once its object URL is ready. */
function Picture({ images, imageId }: { images: ImagesView; imageId: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    images.url(imageId).then(
      (url) => live && setSrc(url),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [images, imageId]);
  return src === null ? (
    <div className="aspect-[3/2] w-full rounded bg-muted" />
  ) : (
    <img src={src} alt="" className="aspect-[3/2] w-full rounded object-cover" />
  );
}

function Slot({ images, item }: { images: ImagesView; item: GalleryItem }) {
  const text = slotText(item);
  return (
    <li
      data-gallery-item
      data-status={item.status}
      data-image-id={item.imageId ?? undefined}
      className="flex flex-col gap-1"
    >
      {text === null && item.imageId !== null ? (
        <Picture images={images} imageId={item.imageId} />
      ) : (
        <div className="flex aspect-[3/2] w-full items-center justify-center rounded bg-muted p-2 text-center text-sm text-muted-foreground">
          {text}
        </div>
      )}
      <span className="text-xs text-muted-foreground">{drawnText(item)}</span>
      {text === null && item.imageId !== null && (
        <Button size="sm" variant="secondary" onClick={() => images.share(item.imageId as string)}>
          共有
        </Button>
      )}
    </li>
  );
}

function Panel({
  images,
  panel,
  onDelete,
}: {
  images: ImagesView;
  panel: PanelState;
  onDelete: () => void;
}) {
  return (
    <li data-panel className="flex flex-col gap-1">
      <Picture images={images} imageId={panel.content.imageId} />
      <span className="text-xs text-muted-foreground">{sharedByText(panel.content.sharedBy)}</span>
      <Button size="sm" variant="outline" onClick={onDelete}>
        削除
      </Button>
    </li>
  );
}

/**
 * The room page's pictures (spec 0011), for desktop browsers, the emulator and end-to-end
 * tests: 「画像」 asks for a drawing, the gallery lists the user's pictures with 共有, and the
 * pictures in the space are listed with 削除, which asks first.
 */
export function ImagesSection({ images }: { images: ImagesView }) {
  // Redraws on every change of the gallery or the panels.
  useSyncExternalStore(
    (listener) => images.subscribe(listener),
    () => images.version,
  );
  const [confirming, setConfirming] = useState<string | null>(null);

  useEffect(() => {
    void images.loadMore();
  }, [images]);

  return (
    <>
      <Button variant="secondary" onClick={() => images.draw()}>
        画像
      </Button>
      <div className="fixed bottom-2 left-2 z-10 flex max-h-[70vh] w-72 flex-col gap-3 overflow-y-auto rounded bg-background/90 p-3">
        <h2 className="text-sm font-medium">空間の画像</h2>
        <ul aria-label="空間の画像" className="grid grid-cols-2 gap-2">
          {images.panels.map((panel) => (
            <Panel
              key={panel.itemId}
              images={images}
              panel={panel}
              onDelete={() => setConfirming(panel.itemId)}
            />
          ))}
        </ul>
        <h2 className="text-sm font-medium">ギャラリー</h2>
        <ul aria-label="ギャラリー" className="grid grid-cols-2 gap-2">
          {images.items.map((item) => (
            <Slot key={item.key} images={images} item={item} />
          ))}
        </ul>
        {images.hasMore && (
          <Button size="sm" variant="ghost" onClick={() => void images.loadMore()}>
            さらに読み込む
          </Button>
        )}
      </div>
      {confirming !== null && (
        <div
          role="alertdialog"
          aria-label="画像の削除"
          className="fixed inset-0 z-20 flex items-center justify-center bg-black/40"
        >
          <div className="flex flex-col gap-3 rounded bg-background p-4">
            <p>この画像を空間から削除しますか？</p>
            <div className="flex justify-between gap-6">
              <Button
                variant="destructive"
                onClick={() => {
                  images.deletePanel(confirming);
                  setConfirming(null);
                }}
              >
                削除
              </Button>
              <Button variant="outline" onClick={() => setConfirming(null)}>
                キャンセル
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
