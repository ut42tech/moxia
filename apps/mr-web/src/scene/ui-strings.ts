import type { MicState } from '../speech/mic-controller';
import type { Page } from './window-content';

/**
 * The labels UIKit draws. They come from here and from the status texts in
 * `room/panel-text.ts`; both feed the LINE Seed atlas the build generates (ADR 0032). English until the i18n task. Text drawn as HTML is Japanese already.
 */
export const UI = {
  pages: {
    summary: 'Summary',
    captions: 'Captions',
    images: 'Images',
    status: 'Status',
  } satisfies Record<Page, string>,
  mic: { on: 'Mic on', off: 'Mic off', unavailable: 'No mic' } satisfies Record<MicState, string>,
  /** The Status page's switch for the head markers (spec 0001). */
  headMarkers: { on: 'Head markers: on', off: 'Head markers: off' },
  summarize: 'Summarize',
  draw: 'Draw',
  share: 'Share',
  delete: 'Delete',
  cancel: 'Cancel',
  confirmDelete: 'Delete this picture from the space?',
  confirmShare: 'Share this picture with the room?',
  /** Over a shared panel: who put it into the room (spec 0011). */
  sharedBy: (name: string) => `Shared by ${name}`,
  needsFlag: 'NEEDS THE WEBXR FLAG (HTML IN CANVAS)',
  /** A gallery cell without a picture (spec 0011). */
  drawing: 'Drawing...',
  busy: '10 at once at most',
  noConversation: 'Nothing said yet',
  couldNotDraw: 'Could not draw',
  noPictures: 'No pictures yet. Press Draw.',
} as const;
