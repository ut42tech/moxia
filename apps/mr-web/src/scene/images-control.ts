import type { GalleryPage, Pose } from '@moxia/protocol';
import type { GalleryItem } from '../room/gallery';
import { placePanel } from '../room/panel-placement';
import { PANEL_WIDTH, type PanelState } from '../room/panels';
import type { RoomLink, Schedule } from '../room/room-link';

/** Clocks and a timer; tests pass their own. */
export interface ImagesClocks {
  /** For waiting after a failed load. */
  now?: () => number;
  /** The gallery's clock (Unix ms), for when a pending drawing turns failed. */
  wall?: () => number;
  schedule?: Schedule;
}

const later: Schedule = (run, ms) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

/** How long after a failed gallery load before trying again. */
const RETRY_MS = 10_000;

/** The parts of `RoomLink` the images use; tests pass a stand-in. */
export type ImagesLink = Pick<
  RoomLink,
  'gallery' | 'panels' | 'requestImage' | 'shareImage' | 'deletePanel' | 'freshHeads' | 'onChange'
>;

/** api's pictures and gallery for this user (see `session/images-api.ts`). */
export interface ImagesApi {
  page(before: number | null): Promise<GalleryPage>;
  image(imageId: string): Promise<Blob>;
}

/**
 * The user's pictures for the room page and the window (spec 0011): the gallery and its
 * pages, the panels in the space, drawing, sharing (placed by the rule in `placePanel`) and
 * deleting. Pictures are fetched once each and kept as object URLs.
 */
export class ImagesControl {
  private readonly listeners = new Set<() => void>();
  private readonly urls = new Map<string, Promise<string>>();
  private loading: Promise<void> | null = null;
  private readonly now: () => number;
  private readonly wall: () => number;
  private readonly schedule: Schedule;
  /** The gallery's and the panels' versions when listeners were last told. */
  private seen = '';
  private stopExpiry: () => void = () => {};
  /** When a failed load may be tried again (ms on `now`'s clock). */
  private retryAt = -Infinity;
  /** Grows on every change, for views that redraw on a snapshot. */
  version = 0;

  constructor(
    private readonly link: ImagesLink,
    private readonly api: ImagesApi,
    /** This user's head in mixed reality, or null outside it. */
    private readonly ownHead: () => Pose | null,
    clocks: ImagesClocks = {},
  ) {
    this.now = clocks.now ?? (() => performance.now());
    this.wall = clocks.wall ?? Date.now;
    this.schedule = clocks.schedule ?? later;
    // Only the gallery and the panels matter here; heads and captions change the room often.
    this.seen = `${link.gallery.version} ${link.panels.version}`;
    link.onChange(() => {
      const seen = `${link.gallery.version} ${link.panels.version}`;
      if (seen === this.seen) return;
      this.seen = seen;
      this.changed();
    });
  }

  get items(): GalleryItem[] {
    return this.link.gallery.items;
  }

  get panels(): PanelState[] {
    return this.link.panels.all;
  }

  /** Whether another page can be loaded: before the first, or while api says there is more. */
  get hasMore(): boolean {
    return !this.link.gallery.loaded || this.link.gallery.next !== null;
  }

  draw(): void {
    this.link.requestImage();
  }

  /**
   * Loads the next page of the gallery; one load at a time, and after a failure not again
   * for `RETRY_MS` (the window asks every frame while its view is near the end).
   */
  loadMore(): Promise<void> {
    if (!this.hasMore || this.now() < this.retryAt) return Promise.resolve();
    this.loading ??= this.api
      .page(this.link.gallery.loaded ? this.link.gallery.next : null)
      .then((page) => {
        this.link.gallery.load(page);
        this.changed();
      })
      .catch((error: unknown) => {
        this.retryAt = this.now() + RETRY_MS;
        console.error('could not load the gallery', error);
      })
      .finally(() => {
        this.loading = null;
      });
    return this.loading;
  }

  share(imageId: string): void {
    const own = this.ownHead();
    const heads = [...this.link.freshHeads().values()].map((h) => h.position);
    if (own !== null) heads.push(own.position);
    const pose = placePanel({
      heads,
      sharer: own,
      panels: this.link.panels.all.map((p) => ({ position: p.position, width: PANEL_WIDTH })),
      width: PANEL_WIDTH,
    });
    this.link.shareImage(imageId, pose);
  }

  /** Deletes a panel; the caller has asked the user to confirm. */
  deletePanel(itemId: string): void {
    this.link.deletePanel(itemId);
  }

  /** The picture as an object URL, fetched once. */
  url(imageId: string): Promise<string> {
    let url = this.urls.get(imageId);
    if (url === undefined) {
      url = this.api.image(imageId).then((blob) => URL.createObjectURL(blob));
      url.catch(() => this.urls.delete(imageId));
      this.urls.set(imageId, url);
    }
    return url;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    this.version++;
    for (const listener of this.listeners) listener();
    this.armExpiry();
  }

  /** Tells listeners again when the oldest pending drawing turns failed on screen. */
  private armExpiry(): void {
    this.stopExpiry();
    const at = this.link.gallery.nextExpiry();
    this.stopExpiry =
      at === null ? () => {} : this.schedule(() => this.changed(), at - this.wall() + 1);
  }
}
