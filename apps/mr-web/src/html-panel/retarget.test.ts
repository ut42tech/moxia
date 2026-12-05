import { afterEach, expect, test, vi } from 'vite-plus/test';
import { type Box, deepestAt, layoutBoxes, Retargeter } from './retarget';

/** Gives `element` the layout values happy-dom does not compute. */
function lay(
  element: HTMLElement,
  box: { left: number; top: number; width: number; height: number },
  offsetParent: Element | null,
) {
  Object.defineProperties(element, {
    offsetLeft: { value: box.left, configurable: true },
    offsetTop: { value: box.top, configurable: true },
    offsetWidth: { value: box.width, configurable: true },
    offsetHeight: { value: box.height, configurable: true },
    offsetParent: { value: offsetParent, configurable: true },
  });
}

/**
 * root (positioned) > content 400 × 300 > paragraph at (20, 100) 360 × 60 > button at
 * (40, 110) 100 × 40, relative to content (the button's offset parent is content: the
 * paragraph is not positioned).
 */
function panelDom() {
  const root = document.createElement('div');
  const content = document.createElement('div');
  const paragraph = document.createElement('p');
  const button = document.createElement('button');
  paragraph.append(button);
  content.append(paragraph);
  root.append(content);
  document.body.append(root);
  lay(root, { left: 0, top: 0, width: 400, height: 300 }, null);
  lay(content, { left: 0, top: 0, width: 400, height: 300 }, root);
  lay(paragraph, { left: 20, top: 100, width: 360, height: 60 }, content);
  lay(button, { left: 40, top: 110, width: 100, height: 40 }, content);
  return { root, content, paragraph, button };
}

afterEach(() => {
  document.body.replaceChildren();
});

function box(element: Element, x: number, y: number, w: number, h: number, children: Box[] = []) {
  return { element, x, y, width: w, height: h, children };
}

test('deepestAt finds the deepest box under the point, or null outside the root box', () => {
  const [root, p, button] = ['div', 'p', 'button'].map((t) => document.createElement(t));
  const tree = box(root, 0, 0, 400, 300, [
    box(p, 20, 100, 360, 60, [box(button, 40, 110, 100, 40)]),
  ]);
  expect(deepestAt(tree, 50, 120)).toBe(button);
  expect(deepestAt(tree, 300, 120)).toBe(p);
  expect(deepestAt(tree, 10, 10)).toBe(root);
  expect(deepestAt(tree, 401, 10)).toBeNull();
  expect(deepestAt(tree, -1, 10)).toBeNull();
});

test('deepestAt prefers the later sibling where boxes overlap (painting order)', () => {
  const [root, a, b] = ['div', 'div', 'div'].map((t) => document.createElement(t));
  const tree = box(root, 0, 0, 100, 100, [box(a, 0, 0, 60, 60), box(b, 40, 40, 60, 60)]);
  expect(deepestAt(tree, 50, 50)).toBe(b);
  expect(deepestAt(tree, 10, 10)).toBe(a);
});

test('layoutBoxes measures from the offset-parent chain, relative to content', () => {
  const { content, paragraph, button } = panelDom();
  expect(layoutBoxes(content)).toEqual(
    box(content, 0, 0, 400, 300, [
      box(paragraph, 20, 100, 360, 60, [box(button, 40, 110, 100, 40)]),
    ]),
  );
});

test('layoutBoxes subtracts the scroll of the elements in between', () => {
  const { content } = panelDom();
  const scroller = document.createElement('div');
  const item = document.createElement('span');
  scroller.append(item);
  content.append(scroller);
  lay(scroller, { left: 0, top: 200, width: 400, height: 100 }, content);
  lay(item, { left: 0, top: 260, width: 400, height: 20 }, content);
  scroller.scrollTop = 50;
  const boxes = layoutBoxes(content);
  expect(boxes.children[1]).toEqual(box(scroller, 0, 200, 400, 100, [box(item, 0, 210, 400, 20)]));
});

test('Retargeter clicks the element under a click on the root, in root-local px', () => {
  const { root, content, button } = panelDom();
  const retargeter = new Retargeter(root, content);
  const click = vi.spyOn(button, 'click');
  // Quest Browser 158 reports the root-local point (CSS px, top-left of the root, which is the
  // top-left of the content) as clientX/clientY of the routed event. This pins that assumption.
  root.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 50, clientY: 120 }));
  expect(click).toHaveBeenCalledTimes(1);
  retargeter.dispose();
  root.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 50, clientY: 120 }));
  expect(click).toHaveBeenCalledTimes(1);
});

test('Retargeter leaves alone events that already target the content', () => {
  const { root, content, button } = panelDom();
  new Retargeter(root, content);
  const click = vi.spyOn(button, 'click');
  const heard = vi.fn();
  button.addEventListener('pointerdown', heard);
  button.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 50, clientY: 120 }));
  button.dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 120 }),
  );
  expect(click).not.toHaveBeenCalled();
  expect(heard).toHaveBeenCalledTimes(1);
});

test('Retargeter forwards pointer events as bubbling copies with the same pointer data', () => {
  const { root, content, button } = panelDom();
  new Retargeter(root, content);
  const heard: PointerEvent[] = [];
  content.addEventListener('pointerdown', (e) => heard.push(e));
  root.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      clientX: 50,
      clientY: 120,
      pointerId: 7,
      pointerType: 'pen',
      isPrimary: true,
      button: 0,
      buttons: 1,
    }),
  );
  expect(heard).toHaveLength(1);
  const [copy] = heard;
  expect(copy.target).toBe(button);
  expect(copy).toBeInstanceOf(PointerEvent);
  expect([copy.clientX, copy.clientY, copy.pointerId, copy.pointerType]).toEqual([
    50,
    120,
    7,
    'pen',
  ]);
  expect([copy.isPrimary, copy.button, copy.buttons]).toEqual([true, 0, 1]);
});

test('Retargeter does nothing for a point outside the content', () => {
  const { root, content, button } = panelDom();
  new Retargeter(root, content);
  const click = vi.spyOn(button, 'click');
  const heard = vi.fn();
  content.addEventListener('pointerup', heard);
  root.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 500, clientY: 10 }));
  root.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 500, clientY: 10 }));
  expect(heard).not.toHaveBeenCalled();
  expect(click).not.toHaveBeenCalled();
});
