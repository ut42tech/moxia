import {
  IMAGE_IN_PROGRESS_MS,
  type GalleryImage,
  type GalleryPage,
  type ImageOutput,
} from '@moxia/protocol';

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
  /** Grows whenever a slot is added or changes. */
  version = 0;

  constructor(
    private readonly here: { roomId: string; roomTitle: string | null },
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Newest first. A drawing still pending `IMAGE_IN_PROGRESS_MS` after it was asked for
   * shows as failed (its job died without reporting); a later `done` still replaces it.
   */
  get items(): GalleryItem[] {
    const stale = this.now() - IMAGE_IN_PROGRESS_MS;
    return [...this.byKey.values()]
      .map((item) =>
        item.status === 'pending' && item.requestedAt < stale
          ? { ...item, status: 'error' as const, reason: 'failed' as const }
          : item,
      )
      .sort((a, b) => b.requestedAt - a.requestedAt);
  }

  /**
   * When the oldest drawing still pending will show as failed (ms on the gallery's clock),
   * or null with none pending.
   */
  nextExpiry(): number | null {
    let first: number | null = null;
    for (const item of this.byKey.values()) {
      if (item.status !== 'pending') continue;
      const at = item.requestedAt + IMAGE_IN_PROGRESS_MS;
      if (at > this.now() && (first === null || at < first)) first = at;
    }
    return first;
  }

  /** How many drawings are in progress here. */
  get drawing(): number {
    return this.items.filter((i) => i.status === 'pending').length;
  }

  load(page: GalleryPage): void {
    for (const image of page.images) this.merge(fromStored(image));
    this.next = page.next;
    this.loaded = true;
    this.version++;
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
    this.version++;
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
