import { useEffect, useState } from 'react';

interface Props {
  imageId: string;
  /** Width over height. */
  aspect: number;
  /** The picture's width in CSS px. */
  width: number;
  url: (imageId: string) => Promise<string>;
}

/**
 * A shared panel's content (spec 0011): the picture. Drawn only (ADR 0030); the panel's
 * frame, who shared it, Delete and its confirmation are UIKit.
 */
export function SharedPicture({ imageId, aspect, width, url }: Props) {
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
  return src === null ? (
    <div className="rounded-xl bg-muted" style={{ width, height }} />
  ) : (
    <img src={src} alt="" className="rounded-xl object-cover" style={{ width, height }} />
  );
}
