import { describe, expect, test } from 'vite-plus/test';
import { windowLook } from './window-look';

const base = { page: 'summary' as const, narrow: false, supported: true, mic: 'on' as const };

describe('windowLook', () => {
  test('the summary page: the image and the Summarize button, its menu item highlighted', () => {
    const look = windowLook(base);
    expect(look.title).toEqual({ text: 'Summary' });
    expect(look.summarize).toEqual({ display: 'flex' });
    expect(look.body).toEqual({ display: 'flex' });
    expect(look.status).toEqual({ display: 'none' });
    expect(look.note).toEqual({ display: 'none' });
    expect(look['nav-summary']?.backgroundColor).toBeDefined();
    expect(look['nav-captions']?.backgroundColor).toBeUndefined();
  });

  test('the status page is UIKit only, with no Summarize button', () => {
    const look = windowLook({ ...base, page: 'status' });
    expect(look.title).toEqual({ text: 'Status' });
    expect(look.summarize).toEqual({ display: 'none' });
    expect(look.body).toEqual({ display: 'none' });
    expect(look.status).toEqual({ display: 'flex' });
  });

  test('without html-in-canvas the HTML pages show the note instead of the image', () => {
    for (const page of ['summary', 'captions'] as const) {
      const look = windowLook({ ...base, page, supported: false });
      expect(look.note).toEqual({ display: 'flex' });
      expect(look.body).toEqual({ display: 'none' });
    }
    expect(windowLook({ ...base, page: 'status', supported: false }).note).toEqual({
      display: 'none',
    });
  });

  test('a narrow window shows only the menu’s icons', () => {
    const wide = windowLook(base);
    const narrow = windowLook({ ...base, narrow: true });
    expect(wide['nav-summary-label']).toEqual({ display: 'flex' });
    expect(narrow['nav-summary-label']).toEqual({ display: 'none' });
    expect(narrow['mic-label']?.display).toBe('none');
    expect(narrow.nav!.width).toBeLessThan(wide.nav!.width as number);
  });

  test('the microphone button shows its state', () => {
    expect(windowLook(base)['mic-on']).toEqual({ display: 'flex' });
    expect(windowLook(base)['mic-off']).toEqual({ display: 'none' });
    const off = windowLook({ ...base, mic: 'off' });
    expect(off['mic-off']).toEqual({ display: 'flex' });
    expect(off['mic-label']?.text).toBe('Mic off');
    expect(windowLook({ ...base, mic: 'unavailable' })['mic-label']?.text).toBe('No mic');
  });

  test('the images page: the UIKit gallery and Draw, no HTML, even without the flag (spec 0011)', () => {
    for (const supported of [true, false]) {
      const look = windowLook({ page: 'images', narrow: false, supported, mic: 'on' });
      expect(look.title).toEqual({ text: 'Images' });
      expect(look.draw).toEqual({ display: 'flex' });
      expect(look.pager).toEqual({ display: 'flex' });
      expect(look.gallery).toEqual({ display: 'flex' });
      expect(look.summarize).toEqual({ display: 'none' });
      expect(look.body).toEqual({ display: 'none' });
      expect(look.note).toEqual({ display: 'none' });
      expect(look['nav-images']?.backgroundColor).toBeDefined();
    }
  });

  test('other pages hide the gallery and its pager', () => {
    const look = windowLook({ page: 'summary', narrow: false, supported: true, mic: 'on' });
    expect(look.gallery).toEqual({ display: 'none' });
    expect(look.pager).toEqual({ display: 'none' });
  });

  test('Draw shows only on the images page', () => {
    expect(windowLook({ page: 'summary', narrow: false, supported: true, mic: 'on' }).draw).toEqual(
      { display: 'none' },
    );
  });
});
