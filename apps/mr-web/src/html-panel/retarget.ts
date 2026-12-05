/** An element's layout box, in CSS px relative to the panel's content, with its children's. */
export interface Box {
  element: Element;
  x: number;
  y: number;
  width: number;
  height: number;
  children: Box[];
}

/**
 * The deepest element whose box holds the point, or `null` when the point is outside `box`.
 * A child is only searched inside its parent's box, and where siblings overlap the later
 * one wins, as it paints on top.
 */
export function deepestAt(box: Box, x: number, y: number): Element | null {
  if (x < box.x || y < box.y || x >= box.x + box.width || y >= box.y + box.height) return null;
  for (let i = box.children.length - 1; i >= 0; i--) {
    const hit = deepestAt(box.children[i], x, y);
    if (hit !== null) return hit;
  }
  return box.element;
}

/**
 * The layout boxes of `content` and its descendants, relative to `content`. They come from
 * `offset*` values, which ignore CSS transforms, so the panel root's XR transform does not
 * affect them (`getBoundingClientRect` would include it). Scrolled elements move their
 * descendants' boxes by their scroll offset.
 */
export function layoutBoxes(content: HTMLElement): Box {
  const origin = offsetInPage(content);
  // `scrollX`/`scrollY`: how far the ancestors from `content` down to `element`'s parent scroll.
  const measure = (element: HTMLElement, scrollX: number, scrollY: number): Box => {
    const at = offsetInPage(element);
    const inner = { x: scrollX + element.scrollLeft, y: scrollY + element.scrollTop };
    return {
      element,
      x: at.x - origin.x - scrollX,
      y: at.y - origin.y - scrollY,
      width: element.offsetWidth,
      height: element.offsetHeight,
      children: [...element.children]
        .filter((child) => child instanceof HTMLElement)
        .map((child) => measure(child, inner.x, inner.y)),
    };
  };
  return measure(content, 0, 0);
}

/** The element's layout position: its offsets summed along the offset-parent chain. */
function offsetInPage(element: HTMLElement): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (let e: Element | null = element; e instanceof HTMLElement; e = e.offsetParent) {
    x += e.offsetLeft;
    y += e.offsetTop;
  }
  return { x, y };
}

const POINTER_TYPES = ['pointerdown', 'pointerup', 'pointermove'] as const;

/**
 * Delivers the browser's input on a panel to the element under it.
 *
 * In XR, the browser routes a ray hit on the panel to its root as trusted pointer and click
 * events, because DOM hit testing stops at the nested drawable content (ADR 0027). This
 * finds the content's deepest element under the event's point and dispatches a copy there,
 * synchronously, inside the trusted event's handler so user activation still applies. A
 * click becomes `element.click()`, so default actions (buttons, links, checkboxes) run.
 *
 * Events whose target is already inside the content are left alone: a browser that
 * hit-tests nested drawables needs nothing from here. Remove this class then.
 */
export class Retargeter {
  private readonly listener = (event: Event) => this.retarget(event);

  constructor(
    private readonly root: HTMLElement,
    private readonly content: HTMLElement,
  ) {
    for (const type of [...POINTER_TYPES, 'click']) root.addEventListener(type, this.listener);
  }

  dispose(): void {
    for (const type of [...POINTER_TYPES, 'click']) {
      this.root.removeEventListener(type, this.listener);
    }
  }

  private retarget(event: Event): void {
    // Copies are dispatched to descendants, so they never come back here as the root's own.
    if (event.target !== this.root || !(event instanceof MouseEvent)) return;
    const { x, y } = rootLocalPoint(event);
    const target = deepestAt(layoutBoxes(this.content), x, y);
    if (target === null) return;
    if (event.type === 'click' && target instanceof HTMLElement) {
      target.click();
    } else if (event instanceof PointerEvent) {
      target.dispatchEvent(new PointerEvent(event.type, pointerInit(event)));
    } else {
      target.dispatchEvent(new MouseEvent(event.type, mouseInit(event)));
    }
  }
}

/**
 * The event's point in CSS px from the root's top-left corner, which is the content's.
 * Quest Browser 158 reports this root-local point as `clientX`/`clientY` of routed events
 * (spike, ADR 0027); this is the one place that relies on it.
 */
function rootLocalPoint(event: MouseEvent): { x: number; y: number } {
  return { x: event.clientX, y: event.clientY };
}

function mouseInit(event: MouseEvent): MouseEventInit {
  return {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: event.view,
    detail: event.detail,
    clientX: event.clientX,
    clientY: event.clientY,
    screenX: event.screenX,
    screenY: event.screenY,
    button: event.button,
    buttons: event.buttons,
    altKey: event.altKey,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
  };
}

function pointerInit(event: PointerEvent): PointerEventInit {
  return {
    ...mouseInit(event),
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    isPrimary: event.isPrimary,
    width: event.width,
    height: event.height,
    pressure: event.pressure,
    tangentialPressure: event.tangentialPressure,
    tiltX: event.tiltX,
    tiltY: event.tiltY,
    twist: event.twist,
  };
}
