/**
 * A recipe's photo moves between its card and its page, framework-free.
 *
 * Opening a recipe from a card, a copy of the card's picture grows into the
 * recipe's photo; going back it shrinks into the card. The copy lies over
 * the page that is already there: nothing waits for it, it takes no tap, and
 * without it the page is as it always was.
 *
 * Not the browser's view transitions: through React they never run on Back,
 * and they hold the page back up to half a second for a photo that is still
 * loading (`docs/photo-move.md`).
 */

/** How long the photo is on its way. */
const MOVE_MS = 300;
/** The copy gives way to the photo it has become. */
const FADE_MS = 120;
/** A page this late no longer follows from the tap. */
const LATE_MS = 5_000;
/** Frames to look for the photo in: a list may draw its cards a moment on. */
const LOOKS = 12;
/** How long the copy stands in for a photo that is still loading. */
const STAND_IN_MS = 2_000;
/** Over the page, under its bars (z-30 and up) and dialogs. */
const LAYER = 20;
/** How far up from a link its card is looked for. */
const CARD_DEPTH = 4;

/** Marks the recipe page's own photo, with the recipe's slug. */
export const RECIPE_PHOTO_ATTR = "data-recipe-photo";
/** Marks the moving copy's layer. */
export const PHOTO_MOVE_ATTR = "data-photo-move";

export type Box = { left: number; top: number; width: number; height: number };

/** The recipe whose page this address is, if it is one. */
export function recipeOf(pathname: string): string | null {
  const slug = /^\/recipe\/([^/]+)\/?$/.exec(pathname)?.[1];
  if (!slug) return null;
  try {
    return decodeURIComponent(slug);
  } catch {
    return null;
  }
}

/** Which recipe photo a picture's address shows, whatever its size. */
export function photoOf(src: string): { slug: string; key: string } | null {
  const found = /\/uploads\/recipe\/([^/?#]+)\/uploads\/([^/?#]+)/.exec(src);
  if (!found) return null;
  try {
    const slug = decodeURIComponent(found[1]);
    return { slug, key: `${slug}/${decodeURIComponent(found[2])}` };
  } catch {
    return null;
  }
}

/** Enough of it on screen to follow: across it all, and half its height. */
export function inView(box: Box, width: number, height: number): boolean {
  if (box.width < 1 || box.height < 1) return false;
  const seen = Math.min(box.top + box.height, height) - Math.max(box.top, 0);
  return (
    box.left >= -1 &&
    box.left + box.width <= width + 1 &&
    seen >= box.height / 2
  );
}

/** Of several cards of one recipe, the one nearest to where it was opened. */
export function nearest<T extends { box: Box }>(
  cards: readonly T[],
  to: Box | null,
): T | undefined {
  if (!to) return cards[0];
  const far = ({ box }: T) =>
    Math.hypot(box.left - to.left, box.top - to.top) +
    Math.abs(box.width - to.width);
  return cards.toSorted((a, b) => far(a) - far(b))[0];
}

type Leaving = {
  slug: string;
  key: string;
  /** Into the recipe's page, or back to a card. */
  into: "page" | "card";
  img: HTMLImageElement;
  /** What will move: loaded by then, or nothing does. */
  copy: HTMLImageElement;
  box: Box;
  radius: string;
  at: number;
};

export type PhotoMoves = {
  /** The router has put another page in the document. */
  arrived(): void;
  stop(): void;
};

export function watchPhotoMoves(win: Window & typeof globalThis): PhotoMoves {
  const doc = win.document;
  const still = win.matchMedia("(prefers-reduced-motion: reduce)");
  let leaving: Leaving | null = null;
  /** The card last opened: Back goes to it, among several of its recipe. */
  let opened: { key: string; box: Box } | null = null;
  let path = win.location.pathname;
  let look = 0;
  let land: (() => void) | null = null;
  /** On its way, or standing in for the page's own photo. */
  let standIn: HTMLImageElement | null = null;

  /** What shows of a picture: its frame's, where that crops it. */
  const frameOf = (img: HTMLImageElement): HTMLElement => {
    const parent = img.parentElement;
    return parent &&
      img !== standIn &&
      win.getComputedStyle(parent).overflowX !== "visible"
      ? parent
      : img;
  };
  const boxOf = (img: HTMLImageElement): Box => {
    const { left, top, width, height } = frameOf(img).getBoundingClientRect();
    return { left, top, width, height };
  };
  const visible = (img: HTMLImageElement, box: Box) => {
    if (!inView(box, win.innerWidth, win.innerHeight)) return false;
    /* A row that scrolls sideways may hold it out of sight. */
    for (let up = img.parentElement; up && up !== doc.body;) {
      if (win.getComputedStyle(up).overflowX !== "visible") {
        const row = up.getBoundingClientRect();
        if (box.left < row.left - 2 || box.left + box.width > row.right + 2) {
          return false;
        }
      }
      up = up.parentElement;
    }
    return true;
  };

  /** The recipe's photo on the card a link is part of. */
  const photoBy = (link: Element, slug: string): HTMLImageElement | null => {
    let card: Element | null = link;
    for (let depth = 0; card && depth < CARD_DEPTH; depth += 1) {
      for (const img of card.querySelectorAll("img")) {
        if (img.hasAttribute(RECIPE_PHOTO_ATTR)) continue;
        if (photoOf(img.currentSrc || img.src)?.slug === slug) return img;
      }
      if (card.matches("li, article, main")) return null;
      card = card.parentElement;
    }
    return null;
  };
  const cardsOf = (slug: string) => {
    const cards = new Map<
      HTMLImageElement,
      { img: HTMLImageElement; box: Box }
    >();
    for (const link of doc.querySelectorAll<HTMLAnchorElement>(
      'a[href*="/recipe/"]',
    )) {
      if (link.origin !== win.location.origin) continue;
      if (recipeOf(link.pathname) !== slug) continue;
      const img = photoBy(link, slug);
      if (!img || cards.has(img)) continue;
      const box = boxOf(img);
      if (visible(img, box)) cards.set(img, { img, box });
    }
    return [...cards.values()];
  };
  const pagePhoto = () =>
    doc.querySelector<HTMLImageElement>(`img[${RECIPE_PHOTO_ATTR}]`);

  /** A picture that is itself still on its way has nothing to move. */
  const leave = (
    img: HTMLImageElement | null | undefined,
    into: Leaving["into"],
  ) => {
    leaving = null;
    if (!img || still.matches || !("animate" in img)) return;
    if (!img.complete || !img.naturalWidth) return;
    const src = img.currentSrc || img.src;
    const photo = photoOf(src);
    const box = boxOf(img);
    if (!photo || !visible(img, box)) return;
    /* The copy already on the page goes on; a new one could load again. */
    const copy = img === standIn ? img : doc.createElement("img");
    if (copy !== img) {
      copy.alt = "";
      copy.decoding = "sync";
      copy.src = src;
    }
    leaving = {
      ...photo,
      into,
      img,
      copy,
      box,
      radius: win.getComputedStyle(frameOf(img)).borderRadius,
      at: win.performance.now(),
    };
    if (into === "page") opened = { key: photo.key, box };
  };

  const onClick = (event: MouseEvent) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.defaultPrevented
    ) {
      return;
    }
    const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>(
      "a[href]",
    );
    if (!link) return;
    leaving = null;
    if (link.origin !== win.location.origin) return;
    if (link.target && link.target !== "_self") return;
    const slug = recipeOf(link.pathname);
    if (slug && link.pathname !== win.location.pathname) {
      leave(photoBy(link, slug), "page");
    }
  };

  /* Ahead of the router's own listener, which draws the page at once. */
  const onHistory = (event: PopStateEvent) => {
    leaving = null;
    if (win.location.pathname === path) return;
    /* The browser has shown the way back itself (a swipe). */
    if (event.hasUAVisualTransition) return;
    const to = recipeOf(win.location.pathname);
    const card = to && nearest(cardsOf(to), null);
    if (card) leave(card.img, "page");
    /* Back before its photo is there: the copy goes back from where it is. */
    else leave(standIn ?? pagePhoto(), "card");
  };

  /* The page may be scrolled while the next one is fetched. */
  const onScroll = () => {
    if (leaving?.img.isConnected) leaving.box = boxOf(leaving.img);
  };

  const move = (from: Leaving, to: HTMLImageElement, box: Box) => {
    const layer = doc.createElement("div");
    layer.setAttribute(PHOTO_MOVE_ATTR, from.into);
    layer.setAttribute("aria-hidden", "true");
    /* As tall as the page, so it scrolls with it and never makes it longer. */
    Object.assign(layer.style, {
      position: "absolute",
      top: "0",
      left: "0",
      width: "100%",
      height: `${doc.documentElement.scrollHeight}px`,
      overflow: "clip",
      pointerEvents: "none",
      zIndex: String(LAYER),
    });
    const { copy } = from;
    if (from.into === "page") standIn = copy;
    Object.assign(copy.style, {
      position: "absolute",
      maxWidth: "none",
      objectFit: "cover",
    });
    layer.append(copy);
    doc.body.append(layer);
    const origin = layer.getBoundingClientRect();
    const at = (where: Box, radius: string) => ({
      left: `${where.left - origin.left}px`,
      top: `${where.top - origin.top}px`,
      width: `${where.width}px`,
      height: `${where.height}px`,
      borderRadius: radius,
    });
    const end = at(box, win.getComputedStyle(frameOf(to)).borderRadius);
    Object.assign(copy.style, end);
    const flight = copy.animate([at(from.box, from.radius), end], {
      duration: MOVE_MS,
      easing: "cubic-bezier(0.2, 0, 0, 1)",
    });
    /* The photo it is becoming isn't there twice. An animation, so that it
     * comes back by itself whatever happens to the rest of this. */
    const hidden = to.animate([{ opacity: 0 }, { opacity: 0 }], MOVE_MS);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = () => {
      clearTimeout(timer);
      to.removeEventListener("load", fade);
      to.removeEventListener("error", done);
      win.removeEventListener("resize", done);
      for (const running of copy.getAnimations()) running.cancel();
      hidden.cancel();
      layer.remove();
      if (standIn === copy) standIn = null;
      if (land === done) land = null;
    };
    const fade = () => {
      clearTimeout(timer);
      const fading = copy.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: FADE_MS,
        fill: "forwards",
      });
      fading.onfinish = done;
    };
    land = done;
    win.addEventListener("resize", done);
    flight.onfinish = () => {
      if (to.complete) {
        fade();
        return;
      }
      to.addEventListener("load", fade, { once: true });
      to.addEventListener("error", done, { once: true });
      timer = setTimeout(fade, STAND_IN_MS);
    };
  };

  /** Where the photo goes, once it is on the page. */
  const targetOf = (from: Leaving) => {
    if (from.into === "page") {
      const img = pagePhoto();
      if (!img || img.getAttribute(RECIPE_PHOTO_ATTR) !== from.slug) return;
      const box = boxOf(img);
      return visible(img, box) ? { img, box } : undefined;
    }
    const near = opened?.key === from.key ? opened.box : null;
    return nearest(cardsOf(from.slug), near);
  };
  /*
   * In a frame's callback: the page has been drawn and scrolled to its
   * place by then, and has not been painted yet.
   */
  const seek = (from: Leaving, looks: number) => {
    look = win.requestAnimationFrame(() => {
      /* From memory, so there at once; else a frame or two later. */
      const { complete, naturalWidth } = from.copy;
      const target = complete && naturalWidth ? targetOf(from) : undefined;
      if (target) {
        const photo = photoOf(target.img.currentSrc || target.img.src);
        /* Another photo by now: a cut, as before. */
        if (photo?.key === from.key) move(from, target.img, target.box);
      } else if (looks > 1) seek(from, looks - 1);
    });
  };

  win.addEventListener("click", onClick, true);
  win.addEventListener("popstate", onHistory, true);
  win.addEventListener("scroll", onScroll, { passive: true });
  return {
    arrived() {
      const from = leaving;
      leaving = null;
      if (win.location.pathname === path) return;
      path = win.location.pathname;
      win.cancelAnimationFrame(look);
      land?.();
      if (
        !from ||
        still.matches ||
        !inView(from.box, win.innerWidth, win.innerHeight) ||
        win.performance.now() - from.at > LATE_MS ||
        (from.into === "page" && recipeOf(path) !== from.slug)
      ) {
        return;
      }
      seek(from, LOOKS);
    },
    stop() {
      win.cancelAnimationFrame(look);
      land?.();
      leaving = null;
      win.removeEventListener("click", onClick, true);
      win.removeEventListener("popstate", onHistory, true);
      win.removeEventListener("scroll", onScroll);
    },
  };
}
