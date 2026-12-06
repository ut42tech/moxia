import type { MicState } from '../speech/mic-controller';
import type { Page } from './window-content';
import { UI } from './ui-strings';

/** The menu's width in UIKit units (= CSS px): with labels, and icons only. */
export const NAV_WIDTH = { wide: 150, narrow: 52 };

const TITLES: Record<Page, string> = UI.pages;
const MIC_LABELS: Record<MicState, string> = UI.mic;
const SELECTED = 'rgba(201, 203, 209, 0.6)';

export interface WindowLookState {
  page: Page;
  /** The window is too narrow for the menu's labels. */
  narrow: boolean;
  /** The session can draw HTML (`html-in-canvas`). */
  supported: boolean;
  mic: MicState;
}

/** UIKit properties per element id of `window.uikitml`. */
export type WindowLook = Record<string, Record<string, unknown>>;

const shown = (on: boolean) => ({ display: on ? 'flex' : 'none' });

/**
 * What the window's parts look like for a page (spec 0010): the menu (its selected item,
 * labels only when wide), the title, the Summarize button, which of the image, the status
 * and the note shows, and the microphone button. Pure; the window applies what changed.
 */
export function windowLook({ page, narrow, supported, mic }: WindowLookState): WindowLook {
  // Summary and captions are drawn HTML; the gallery is UIKit with plain textures.
  const html = page === 'summary' || page === 'captions';
  const images = page === 'images';
  const look: WindowLook = {
    nav: { width: narrow ? NAV_WIDTH.narrow : NAV_WIDTH.wide },
    title: { text: TITLES[page] },
    summarize: shown(page === 'summary'),
    draw: shown(images),
    pager: shown(images),
    gallery: shown(images),
    body: shown(html && supported),
    note: shown(html && !supported),
    status: shown(page === 'status'),
    'mic-on': shown(mic === 'on'),
    'mic-off': shown(mic !== 'on'),
    'mic-label': { ...shown(!narrow), text: MIC_LABELS[mic] },
  };
  for (const item of Object.keys(TITLES) as Page[]) {
    look[`nav-${item}`] = { backgroundColor: item === page ? SELECTED : undefined };
    look[`nav-${item}-label`] = shown(!narrow);
  }
  return look;
}
