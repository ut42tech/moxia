import type { GalleryImage, GalleryPage, ImageOutput } from '@moxia/protocol';

/** One slot of the user's gallery (spec 0011): a picture, a drawing, or a refused request. */
export interface GalleryItem {
  /** Stable for the slot: the image id, or `request:<requestId>` for a refused request. */
  key: string;
  imageId: string | null;
  status: 'pending' | 'done' | 'error';
  reason: 'busy' | 'no-conversation' | 'failed' | null;
  /** The prompt the agent wrote; '' until a page from api brings it. */
  prompt: string;
  roomId: string;
  roomTitle: string | null;
  requestedAt: number;
}

/**
 * The user's gallery, without rendering (spec 0011): pages from api, plus what the agent
 * says live in this room. Newest first. A picture's state only moves forward
 * (pending → done or error), whichever source brings it first.
 */
export class Gallery {
  private readonly byKey = new Map<string, GalleryItem>();
  next: number | null = null;
  /** True once the first page has been loaded. */
  loaded = false;

  constructor(
    private readonly here: { roomId: string; roomTitle: string | null },
    private readonly now: () => number = Date.now,
  ) {}

  get items(): GalleryItem[] {
    return [...this.byKey.values()].sort((a, b) => b.requestedAt - a.requestedAt);
  }

  /** How many drawings are in progress here. */
  get drawing(): number {
    return this.items.filter((i) => i.status === 'pending').length;
  }

  load(page: GalleryPage): void {
    for (const image of page.images) this.merge(fromStored(image));
    this.next = page.next;
    this.loaded = true;
  }

  apply(output: ImageOutput): void {
    const key = output.imageId ?? `request:${output.requestId}`;
    const known = this.byKey.get(key);
    this.merge({
      key,
      imageId: output.imageId,
      status: output.status,
      reason: output.reason,
      prompt: known?.prompt ?? '',
      roomId: known?.roomId ?? this.here.roomId,
      roomTitle: known?.roomTitle ?? this.here.roomTitle,
      requestedAt: known?.requestedAt ?? this.now(),
    });
  }

  private merge(next: GalleryItem): void {
    const known = this.byKey.get(next.key);
    if (known === undefined) {
      this.byKey.set(next.key, next);
      return;
    }
    const ended = known.status !== 'pending';
    this.byKey.set(next.key, {
      ...known,
      status: ended ? known.status : next.status,
      reason: ended ? known.reason : next.reason,
      prompt: next.prompt !== '' ? next.prompt : known.prompt,
      roomTitle: next.roomTitle ?? known.roomTitle,
    });
  }
}

function fromStored(image: GalleryImage): GalleryItem {
  return {
    key: image.id,
    imageId: image.id,
    status: image.status,
    reason: image.reason,
    prompt: image.prompt,
    roomId: image.roomId,
    roomTitle: image.roomTitle,
    requestedAt: image.requestedAt,
  };
}
