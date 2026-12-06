import { useEffect, useState } from 'react';
import { sharedByText } from './gallery-text';

/** The label's height under the picture, in CSS px. */
export const SHARED_LABEL_PX = 44;

interface Props {
  imageId: string;
  /** Width over height. */
  aspect: number;
  sharedBy: string;
  /** The picture's width in CSS px. */
  width: number;
  url: (imageId: string) => Promise<string>;
}

/**
 * A shared panel's content (spec 0011): the picture and who shared it. Drawn only (ADR
 * 0030); the panel's frame, Delete and its confirmation are UIKit.
 */
export function SharedPicture({ imageId, aspect, sharedBy, width, url }: Props) {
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
  const height = Math.round(width / aspect);
  return (
    <div className="flex flex-col bg-card" style={{ width }}>
      {src === null ? (
        <div className="rounded-xl bg-muted" style={{ height }} />
      ) : (
        <img src={src} alt="" className="rounded-xl object-cover" style={{ width, height }} />
      )}
      <span
        className="text-xl leading-none text-muted-foreground"
        style={{ height: SHARED_LABEL_PX, paddingTop: 14 }}
      >
        {sharedByText(sharedBy)}
      </span>
    </div>
  );
}
