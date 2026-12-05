import { describe, expect, test } from 'vite-plus/test';
import { SummaryScroll } from './summary-scroll';

describe('SummaryScroll', () => {
  test('follows the end while streaming', () => {
    const scroll = new SummaryScroll();
    scroll.layout(500, 300);
    expect(scroll.position).toBe(200);
    scroll.layout(800, 300);
    expect(scroll.position).toBe(500);
  });

  test('up stops following; layout keeps the place', () => {
    const scroll = new SummaryScroll();
    scroll.layout(800, 300);
    scroll.up();
    expect(scroll.position).toBe(380);
    scroll.layout(1000, 300);
    expect(scroll.position).toBe(380);
  });

  test('down to the end resumes following', () => {
    const scroll = new SummaryScroll();
    scroll.layout(800, 300);
    scroll.up();
    scroll.down();
    expect(scroll.position).toBe(500);
    scroll.layout(1000, 300);
    expect(scroll.position).toBe(700);
  });

  test('text that fits cannot scroll', () => {
    const scroll = new SummaryScroll();
    scroll.layout(200, 300);
    expect(scroll.position).toBe(0);
    expect(scroll.canUp).toBe(false);
    expect(scroll.canDown).toBe(false);
  });

  test('up and down say whether they can move', () => {
    const scroll = new SummaryScroll();
    scroll.layout(800, 300);
    expect(scroll.canUp).toBe(true);
    expect(scroll.canDown).toBe(false);
    scroll.up();
    expect(scroll.canDown).toBe(true);
  });

  test('narrowing keeps the position valid', () => {
    const scroll = new SummaryScroll();
    scroll.layout(800, 300);
    scroll.up();
    scroll.up();
    scroll.layout(400, 300);
    expect(scroll.position).toBeLessThanOrEqual(100);
    expect(scroll.position).toBeGreaterThanOrEqual(0);
  });

  test('up never goes above the top', () => {
    const scroll = new SummaryScroll();
    scroll.layout(400, 300);
    scroll.up();
    expect(scroll.position).toBe(0);
  });

  test('follow() after reading back jumps to the end', () => {
    const scroll = new SummaryScroll();
    scroll.layout(800, 300);
    scroll.up();
    scroll.follow();
    scroll.layout(900, 300);
    expect(scroll.position).toBe(600);
  });
});
