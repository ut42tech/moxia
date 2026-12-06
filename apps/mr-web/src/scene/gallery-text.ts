import type { GalleryItem } from '../room/gallery';

/** What a gallery slot says instead of a picture (spec 0011), or null for a picture. */
export function slotText({ status, reason }: GalleryItem): string | null {
  if (status === 'pending') return '描いています…';
  if (status === 'done') return null;
  if (reason === 'busy') return '同時に描けるのは10枚までです';
  if (reason === 'no-conversation') return 'まだ会話がありません。';
  return '描けませんでした';
}

/** The label under a shared panel. */
export function sharedByText(name: string): string {
  return `${name}さんが共有`;
}

/** Where and when a picture was drawn, short. */
export function drawnText({ roomTitle, requestedAt }: GalleryItem): string {
  const at = new Date(requestedAt);
  const time = `${at.getMonth() + 1}/${at.getDate()} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return `${roomTitle ?? '無題のルーム'} · ${time}`;
}
