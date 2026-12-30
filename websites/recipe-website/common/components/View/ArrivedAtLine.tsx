"use client";

import { useEffect } from "react";

/** A line's own anchor: `#ingredient-3`, `#step-4`. */
const LINE = /^#(?:ingredient|step)-\d+$/;

/**
 * Marks the line a link led to (`data-linked`), so it can be told from the
 * ones around it: a list that fits the screen doesn't scroll, and `:target`
 * isn't set by a link followed inside the app. Until the next touch or key.
 */
export function ArrivedAtLine() {
  useEffect(() => {
    const { hash } = window.location;
    const line = LINE.test(hash) && document.getElementById(hash.slice(1));
    if (!line) return;
    line.dataset.linked = "";
    const clear = () => {
      delete line.dataset.linked;
      window.removeEventListener("pointerdown", clear);
      window.removeEventListener("keydown", clear);
    };
    window.addEventListener("pointerdown", clear);
    window.addEventListener("keydown", clear);
    return clear;
  }, []);
  return null;
}
