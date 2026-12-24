/**
 * Which part of the page a middle-button scroll moves (70j), framework-free.
 *
 * A press can land in several areas at once: a row that goes sideways, in a
 * panel that goes up and down, on a page that does too. Each direction gets
 * its own list of them, innermost first, and moves the first that can still
 * go that way (`areaFor`). So a sideways row on a page doesn't stop the page
 * going down, and a panel at its end lets the page have the next move.
 */

export type Axis = "x" | "y";
/** Back (left, up), nowhere, or on (right, down). */
export type Way = -1 | 0 | 1;
export type Areas = Record<Axis, Element[]>;

const AXES: Axis[] = ["x", "y"];

/**
 * Less room than this isn't a place to scroll: a row of cards with a shadow
 * or a focus ring often has two or three pixels of it up and down, which
 * would catch every move meant for the page.
 */
const LEAST_PX = 8;

/** How far an element can go in all. */
function room(el: Element, axis: Axis): number {
  return axis === "y"
    ? el.scrollHeight - el.clientHeight
    : el.scrollWidth - el.clientWidth;
}

/** Whether `el` has anywhere left to go. */
export function canGo(el: Element, axis: Axis, way: Way): boolean {
  if (!way) return false;
  const at = axis === "y" ? el.scrollTop : el.scrollLeft;
  /* A zoomed page's last pixel is often a fraction away. */
  return way < 0 ? at > 0 : at < room(el, axis) - 1;
}

/** The innermost area that can go this way now. */
export function areaFor(areas: Areas, axis: Axis, way: Way): Element | null {
  return areas[axis].find((el) => canGo(el, axis, way)) ?? null;
}

const scrolls = (overflow: string) =>
  overflow === "auto" || overflow === "scroll";
const shut = (overflow: string) => overflow === "hidden" || overflow === "clip";

/**
 * The areas around `start`, for each direction, innermost first.
 *
 * It follows what a wheel does: an `overscroll-behavior` other than `auto`
 * keeps the move inside, and something fixed to the window (a sheet, a
 * popover) hands on to the page, not to what it was written inside of. What
 * covers the page as a dialog keeps the move: `aria-modal` says so, and a
 * Radix dialog locks the body.
 */
export function areasAround(start: Element): Areas {
  const doc = start.ownerDocument;
  const style = (el: Element) => doc.defaultView!.getComputedStyle(el);
  const areas: Areas = { x: [], y: [] };
  const open = { x: true, y: true };

  let el: Element | null = start;
  while (el && el !== doc.body && el !== doc.documentElement) {
    const css: CSSStyleDeclaration = style(el);
    for (const axis of AXES) {
      if (!open[axis]) continue;
      if (!scrolls(axis === "y" ? css.overflowY : css.overflowX)) continue;
      if (room(el, axis) >= LEAST_PX) areas[axis].push(el);
      const past =
        axis === "y" ? css.overscrollBehaviorY : css.overscrollBehaviorX;
      if (past === "contain" || past === "none") open[axis] = false;
    }
    if (el.getAttribute("aria-modal") === "true") return areas;
    el = css.position === "fixed" ? null : el.parentElement;
  }

  const page = doc.scrollingElement;
  if (!page) return areas;
  const outer = [doc.documentElement, doc.body].map(style);
  for (const axis of AXES) {
    const locked = outer.some((css) =>
      shut(axis === "y" ? css.overflowY : css.overflowX),
    );
    if (open[axis] && !locked && room(page, axis) >= LEAST_PX) {
      areas[axis].push(page);
    }
  }
  return areas;
}
