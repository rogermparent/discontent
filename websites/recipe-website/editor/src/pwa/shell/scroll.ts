/**
 * Puts a page's scroll back (70c), framework-free.
 *
 * The page may still be loading, too short to scroll that far, and Next
 * scrolls a page it pushed to its top as the page mounts, sometimes after
 * this has run. So the position is held: tried again whenever the page's
 * height changes or something else scrolls, until it has stood for a
 * moment, the reader takes over, or it has taken too long.
 */

const SETTLE_MS = 400;
const LIMIT_MS = 4_000;
const TAKES_OVER = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * Returns a cancel; `done` is called once, on any end but a cancel, with
 * where the page is: still `y` when it never grew that tall.
 */
export function holdScroll(
  win: Window & typeof globalThis,
  y: number,
  done: (y: number) => void,
): () => void {
  let settle: ReturnType<typeof setTimeout> | undefined;
  const apply = () => {
    if (Math.abs(win.scrollY - y) > 1) {
      win.scrollTo({ top: y, behavior: "instant" });
    }
    clearTimeout(settle);
    if (Math.abs(win.scrollY - y) <= 1) settle = setTimeout(end, SETTLE_MS);
  };
  const stop = () => {
    clearTimeout(settle);
    clearTimeout(limit);
    sizes.disconnect();
    win.removeEventListener("scroll", apply);
    for (const type of TAKES_OVER) win.removeEventListener(type, end, true);
  };
  const end = () => {
    stop();
    done(win.scrollY);
  };
  const sizes = new win.ResizeObserver(apply);
  sizes.observe(win.document.body);
  win.addEventListener("scroll", apply, { passive: true });
  for (const type of TAKES_OVER) {
    win.addEventListener(type, end, { capture: true, passive: true });
  }
  const limit = setTimeout(() => {
    stop();
    done(y);
  }, LIMIT_MS);
  apply();
  return stop;
}
