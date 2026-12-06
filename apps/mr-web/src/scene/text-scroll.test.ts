import { describe, expect, test } from 'vite-plus/test';
import { TextScroll } from './text-scroll';

describe('TextScroll', () => {
  test('follows the end while streaming', () => {
    const scroll = new TextScroll();
    scroll.layout(500, 300);
    expect(scroll.position).toBe(200);
    scroll.layout(800, 300);
    expect(scroll.position).toBe(500);
  });

  test('dragging the text down shows earlier text and stops following', () => {
    const scroll = new TextScroll();
    scroll.layout(800, 300);
    scroll.beginDrag();
    scroll.dragTo(-120); // the finger moved 120 px down
    expect(scroll.position).toBe(380);
    scroll.layout(1000, 300);
    expect(scroll.position).toBe(380);
  });

  test('dragging back to the end resumes following', () => {
    const scroll = new TextScroll();
    scroll.layout(800, 300);
    scroll.beginDrag();
    scroll.dragTo(-120);
    scroll.dragTo(0);
    expect(scroll.position).toBe(500);
    scroll.layout(1000, 300);
    expect(scroll.position).toBe(700);
  });

  test('a drag is measured from where it began, and stays within the text', () => {
    const scroll = new TextScroll();
    scroll.layout(800, 300);
    scroll.beginDrag();
    scroll.dragTo(-1000);
    expect(scroll.position).toBe(0);
    scroll.dragTo(-450);
    expect(scroll.position).toBe(50);
    scroll.beginDrag();
    scroll.dragTo(30);
    expect(scroll.position).toBe(80);
  });

  test('text that fits cannot scroll and shows no marker', () => {
    const scroll = new TextScroll();
    scroll.layout(200, 300);
    scroll.beginDrag();
    scroll.dragTo(-50);
    expect(scroll.position).toBe(0);
    expect(scroll.thumb).toBeNull();
  });

  test('the marker shows which part of the text is visible, as fractions of the view', () => {
    const scroll = new TextScroll();
    scroll.layout(1200, 300);
    expect(scroll.thumb).toEqual({ start: 0.75, size: 0.25 });
    scroll.beginDrag();
    scroll.dragTo(-900);
    expect(scroll.thumb).toEqual({ start: 0, size: 0.25 });
  });

  test('narrowing keeps the position valid', () => {
    const scroll = new TextScroll();
    scroll.layout(800, 300);
    scroll.beginDrag();
    scroll.dragTo(-240);
    scroll.layout(400, 300);
    expect(scroll.position).toBeLessThanOrEqual(100);
    expect(scroll.position).toBeGreaterThanOrEqual(0);
  });

  test('follow() after reading back jumps to the end', () => {
    const scroll = new TextScroll();
    scroll.layout(800, 300);
    scroll.beginDrag();
    scroll.dragTo(-120);
    scroll.follow();
    scroll.layout(900, 300);
    expect(scroll.position).toBe(600);
  });
});

test('toTop shows the start and stays there as the content grows', () => {
  const scroll = new TextScroll();
  scroll.layout(1000, 300);
  scroll.toTop();
  expect(scroll.position).toBe(0);
  scroll.layout(2000, 300);
  expect(scroll.position).toBe(0);
});
