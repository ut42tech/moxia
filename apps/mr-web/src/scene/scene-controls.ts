import type { RoomLink } from '../room/room-link';
import type { ImagesControl } from './images-control';
import type { MixedRealityEntry } from './mixed-reality-entry';

/** What the room's 2D page can do with its scene, once the scene has started. */
export interface SceneControls {
  /** Entering mixed reality from the page (spec 0006). */
  entry: MixedRealityEntry;
  /** Asking the agent for a summary (spec 0009). */
  summary: SummaryControl;
  /** Drawing, the gallery, and the pictures in the space (spec 0011). */
  images: ImagesControl;
}

/**
 * The page's summary request (spec 0009): busy while a summary streams, and whether the open
 * immersive session lacks the `html-in-canvas` feature the panel needs.
 */
export class SummaryControl {
  constructor(
    private readonly link: Pick<RoomLink, 'outputs' | 'requestSummary' | 'onChange'>,
    private readonly flagMissing: () => boolean,
  ) {}

  get busy(): boolean {
    return this.link.outputs.busy;
  }

  /** Whether an immersive session is open without `html-in-canvas` (the WebXR experiments flag). */
  get needsFlag(): boolean {
    return this.flagMissing();
  }

  request(): void {
    this.link.requestSummary();
  }

  /** Calls `listener` when `busy` may have changed, and when a session starts or ends. */
  subscribe(listener: () => void): () => void {
    return this.link.onChange(listener);
  }
}
