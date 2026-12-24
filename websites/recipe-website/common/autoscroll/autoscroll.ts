/**
 * Middle-button scrolling for the installed app (70j), framework-free.
 *
 * Press the middle button, move away from the press, and what is under it
 * scrolls, faster the farther you go. Chrome has this on Windows; on Linux it
 * is behind a flag that puts a warning over the window. Let go
 * where you pressed and it goes on until the next press, Escape or wheel;
 * press, drag and let go, and it ends as you do.
 *
 * **What the middle button already did stands.** A press on a link starts
 * nothing: a click there still opens a tab. Only dragging off from one
 * scrolls, since a page of cards has little else to press. A text field is
 * the browser's (Linux pastes the selection there), and so is a scrollbar,
 * and whatever cancels the press has a use for it (the tab strip).
 *
 * **A pane lies over the window while it runs**, with the marker on it. So
 * nothing under the pointer lights up or is pressed, whatever opened the
 * menu or dialog below doesn't see a press outside it, and the click that
 * would follow a dragged link's press has no link to land on.
 */
import { areaFor, areasAround, type Areas, type Axis, type Way } from "./areas";
import { speedAt, STILL_PX, withoutDrift } from "./speed";

type Win = Window & typeof globalThis;

const MIDDLE = 1;
/** The middle button in `buttons`. */
const MIDDLE_HELD = 4;
/** On `<html>`'s pane, for `shell.css` and the specs. */
export const PANE = "data-autoscroll";

/** Linux's paste comes a moment after the release. */
const PASTE_MS = 400;
/** A frame that took longer (a page loading in) doesn't jump. */
const LONGEST_FRAME_MS = 50;

const NOT_TYPED = "button,checkbox,radio,range,submit,reset,image"
  .split(",")
  .map((type) => `:not([type=${type}])`)
  .join("");
/** Where a middle press belongs to the browser. */
const BROWSERS = `input${NOT_TYPED},textarea,select,iframe,embed,object`;

/** Chromium scrolls by the middle button itself on Windows, and only there. */
export function browserHasIt(nav: Navigator): boolean {
  const named = (nav as { userAgentData?: { platform?: string } }).userAgentData
    ?.platform;
  return /^win/i.test(named || nav.platform);
}

function onScrollbar(el: Element, event: MouseEvent): boolean {
  const root = el.ownerDocument.documentElement;
  if (el === root) {
    return (
      event.clientX >= root.clientWidth || event.clientY >= root.clientHeight
    );
  }
  /* Something inline has no client box, and no scrollbar. */
  if (!el.clientWidth) return false;
  const box = el.getBoundingClientRect();
  return (
    event.clientX - box.left - el.clientLeft >= el.clientWidth ||
    event.clientY - box.top - el.clientTop >= el.clientHeight
  );
}

const ARROWS: Record<Axis, string> = {
  y: "M16 5l4 5h-8zM16 27l4-5h-8z",
  x: "M5 16l5-4v8zM27 16l-5-4v8z",
};

/** The pane and its marker: a dot, with arrows for the ways it can go. */
function makePane(doc: Document, x: number, y: number, areas: Areas) {
  const pane = doc.createElement("div");
  pane.setAttribute(PANE, "");
  pane.setAttribute("aria-hidden", "true");
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 32 32");
  svg.style.left = `${x}px`;
  svg.style.top = `${y}px`;
  const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute(
    "d",
    "M16 13.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z" +
      (areas.y.length ? ARROWS.y : "") +
      (areas.x.length ? ARROWS.x : ""),
  );
  svg.append(path);
  pane.append(svg);
  doc.body.append(pane);
  return pane;
}

function cursorFor(areas: Areas, way: Record<Axis, Way>): string {
  const ns = areas.y.length ? ["n", "", "s"][way.y + 1] : "";
  const ew = areas.x.length ? ["w", "", "e"][way.x + 1] : "";
  if (ns || ew) return `${ns}${ew}-resize`;
  if (areas.x.length && areas.y.length) return "all-scroll";
  return areas.y.length ? "ns-resize" : "ew-resize";
}

type Point = { x: number; y: number };

/**
 * Listens on `win`; returns the teardown, which also ends a scroll that is
 * running. `enabled` is asked at each press.
 */
export function installAutoscroll(
  win: Win,
  { enabled }: { enabled: () => boolean },
): () => void {
  const doc = win.document;
  /** A press on a link that may yet be dragged. */
  let waiting: (Point & { areas: Areas }) | null = null;
  let run: {
    areas: Areas;
    from: Point;
    to: Point;
    /** The press that began it is still down. */
    held: boolean;
    /** It has gone somewhere while held: letting go ends it. */
    dragged: boolean;
    way: Record<Axis, Way>;
    area: Record<Axis, Element | null>;
    /** What a whole pixel left over. */
    rest: Record<Axis, number>;
    reduced: boolean;
    last: number;
    frame: number;
  } | null = null;
  let pane: HTMLElement | null = null;
  /** It has ended with a button still down: the pane stays for the release,
   * and nobody else hears of it. */
  let swallowing = false;
  let noPasteUntil = 0;

  const clearPane = () => {
    pane?.remove();
    pane = null;
  };
  const end = (buttonDown: boolean) => {
    if (!run) return;
    win.cancelAnimationFrame(run.frame);
    run = null;
    swallowing = buttonDown;
    if (!buttonDown) return clearPane();
    pane?.replaceChildren();
    if (pane) pane.style.cursor = "";
  };
  const stop = () => end(!!run?.held);

  const step = (now: number) => {
    if (!run) return;
    const { areas, from, to, way, area, rest, reduced } = run;
    /* The page it was on has gone. */
    if (![...areas.x, ...areas.y].some((el) => el.isConnected)) return stop();
    const ms = Math.min(LONGEST_FRAME_MS, Math.max(0, now - run.last));
    run.last = now;
    const away = withoutDrift(
      { x: to.x - from.x, y: to.y - from.y },
      { x: areas.x.length > 0, y: areas.y.length > 0 },
    );
    for (const axis of ["x", "y"] as const) {
      const speed = speedAt(away[axis], reduced);
      const next = Math.sign(speed) as Way;
      /*
       * An area is taken as the pointer sets off, and kept until it turns:
       * a panel that reaches its end stops there, and a list that loads
       * more goes on. Set off again, and the page around it moves.
       */
      if (next !== way[axis] || !area[axis]) {
        way[axis] = next;
        area[axis] = areaFor(areas, axis, next);
        rest[axis] = 0;
      }
      const el = area[axis];
      if (!el) continue;
      const due = rest[axis] + speed * ms;
      const whole = Math.trunc(due);
      rest[axis] = due - whole;
      if (whole) {
        el.scrollBy({
          [axis === "y" ? "top" : "left"]: whole,
          behavior: "instant",
        });
      }
    }
    if (pane) pane.style.cursor = cursorFor(areas, way);
    run.frame = win.requestAnimationFrame(step);
  };

  const begin = (from: Point, to: Point, areas: Areas, dragged: boolean) => {
    waiting = null;
    clearPane();
    pane = makePane(doc, from.x, from.y, areas);
    pane.style.cursor = cursorFor(areas, { x: 0, y: 0 });
    run = {
      areas,
      from,
      to,
      held: true,
      dragged,
      way: { x: 0, y: 0 },
      area: { x: null, y: null },
      rest: { x: 0, y: 0 },
      reduced: win.matchMedia("(prefers-reduced-motion: reduce)").matches,
      last: win.performance.now(),
      frame: win.requestAnimationFrame(step),
    };
  };

  /* On the way up, so what has its own use for the press has cancelled it. */
  const press = (event: MouseEvent) => {
    if (event.button !== MIDDLE || run || swallowing) return;
    waiting = null;
    const at = event.target;
    if (
      !(at instanceof win.Element) ||
      !enabled() ||
      browserHasIt(win.navigator)
    )
      return;
    if (doc.fullscreenElement) return;
    if (at.closest(BROWSERS) || (at as HTMLElement).isContentEditable) return;
    const link = at.closest("a[href], area[href]");
    /* A link's press may be cancelled already, for its tab (`capture.ts`). */
    if ((event.defaultPrevented && !link) || onScrollbar(at, event)) return;
    const areas = areasAround(at);
    if (!areas.x.length && !areas.y.length) return;
    const from = { x: event.clientX, y: event.clientY };
    if (link) {
      waiting = { ...from, areas };
      return;
    }
    /* No focus moves, and no browser with the flag on starts its own. */
    event.preventDefault();
    noPasteUntil = Infinity;
    begin(from, from, areas, false);
  };

  const released = () => {
    waiting = null;
    if (noPasteUntil === Infinity) {
      noPasteUntil = win.performance.now() + PASTE_MS;
    }
    if (!run) return;
    run.held = false;
    if (run.dragged) stop();
  };

  const move = (event: PointerEvent) => {
    const to = { x: event.clientX, y: event.clientY };
    /* A release that never came here. */
    if (!event.buttons && swallowing) {
      swallowing = false;
      clearPane();
    }
    if ((waiting || run?.held) && !(event.buttons & MIDDLE_HELD)) released();
    if (run) {
      run.to = to;
      const { from } = run;
      if (Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) > STILL_PX)
        run.dragged ||= run.held;
    } else if (
      waiting &&
      Math.hypot(to.x - waiting.x, to.y - waiting.y) > STILL_PX
    ) {
      noPasteUntil = Infinity;
      begin({ x: waiting.x, y: waiting.y }, to, waiting.areas, true);
    }
  };

  const quiet = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  /* Ahead of everyone (capture): any press ends it, and does no more. The
   * mouse's own Back and Forward do what they do. */
  const down = (event: PointerEvent) => {
    if (!run) {
      swallowing = false;
      noPasteUntil = 0;
      clearPane();
      return;
    }
    end(event.button <= 2);
    if (!swallowing) return;
    /* Cancelled, it would send no `mouseup` to hear the end by. */
    event.stopImmediatePropagation();
  };
  const swallow = (event: Event) => {
    if (swallowing) quiet(event);
  };
  const up = (event: MouseEvent) => {
    if (event.button === MIDDLE && (run || noPasteUntil === Infinity)) {
      event.preventDefault();
      released();
    }
    if (!swallowing) return;
    quiet(event);
    if (event.button === MIDDLE) {
      noPasteUntil = win.performance.now() + PASTE_MS;
    }
    /* Gone before its click, which then has nothing to land on. */
    clearPane();
    win.setTimeout(() => {
      swallowing = false;
    });
  };
  const paste = (event: Event) => {
    if (win.performance.now() < noPasteUntil) quiet(event);
  };
  const key = (event: KeyboardEvent) => {
    noPasteUntil = 0;
    if (!run) return;
    if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
    stop();
    /* Escape ends this, not the dialog it was in. */
    if (event.key === "Escape") quiet(event);
  };
  const hidden = () => {
    if (doc.visibilityState === "hidden") stop();
  };

  const stops: (() => void)[] = [];
  const on = <E extends Event>(
    target: EventTarget,
    type: string,
    listener: (event: E) => void,
    options?: AddEventListenerOptions,
  ) => {
    target.addEventListener(type, listener as EventListener, options);
    stops.push(() =>
      target.removeEventListener(type, listener as EventListener, options),
    );
  };
  const first = { capture: true };
  on(win, "mousedown", press);
  on(win, "pointerdown", down, first);
  on(win, "mousedown", swallow, first);
  on(win, "contextmenu", swallow, first);
  on(win, "click", swallow, first);
  on(win, "auxclick", swallow, first);
  on(win, "mouseup", up, first);
  on(win, "pointermove", move, { capture: true, passive: true });
  on(win, "paste", paste, first);
  on(win, "keydown", key, first);
  on(win, "wheel", stop, { capture: true, passive: true });
  on(win, "blur", stop);
  on(win, "pagehide", stop);
  on(doc, "visibilitychange", hidden);
  return () => {
    end(false);
    clearPane();
    for (const off of stops) off();
  };
}
