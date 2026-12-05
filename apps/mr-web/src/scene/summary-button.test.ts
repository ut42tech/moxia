import { describe, expect, test } from 'vite-plus/test';
import { SummaryButton } from './summary-button';

const ready = { shown: true, idle: true, supported: true };

describe('SummaryButton', () => {
  test('takes presses only while shown, idle and supported', () => {
    expect(new SummaryButton().next(ready)).toEqual({
      pointerEvents: 'auto',
      opacity: 1,
      note: false,
    });
    expect(new SummaryButton().next({ ...ready, shown: false })).toEqual({
      pointerEvents: 'none',
      opacity: 1,
      note: false,
    });
  });

  test('dimmed while busy; dimmed with the note when the session cannot draw panels', () => {
    expect(new SummaryButton().next({ ...ready, idle: false })).toEqual({
      pointerEvents: 'none',
      opacity: 0.4,
      note: false,
    });
    expect(new SummaryButton().next({ ...ready, supported: false })).toEqual({
      pointerEvents: 'none',
      opacity: 0.4,
      note: true,
    });
  });

  test('null when nothing applied would change', () => {
    const button = new SummaryButton();
    button.next(ready);
    expect(button.next(ready)).toBeNull();
  });

  test('a summary started elsewhere while the panel is hidden dims the button before it shows', () => {
    const button = new SummaryButton();
    button.next({ ...ready, shown: false });
    // Requested from the 2D page: still hidden, so it stays unpressable, but it dims now.
    expect(button.next({ ...ready, shown: false, idle: false })?.opacity).toBe(0.4);
    // The palm turns: it shows dimmed and unpressable, with nothing new to apply.
    expect(button.next({ ...ready, idle: false })).toBeNull();
  });

  test('forget makes the next state apply again (a new document)', () => {
    const button = new SummaryButton();
    button.next(ready);
    button.forget();
    expect(button.next(ready)).not.toBeNull();
  });
});
