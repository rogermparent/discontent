"use client";

import { useEffect } from "react";

/**
 * Inside a recipe form that was just filled: press its Save, once, as a
 * person would. The form's own refusals still hold (`saveHold.tsx`, a field
 * the browser finds wrong), and then it stays as filled. `onDone` runs first,
 * so a form mounted again is not sent again.
 */
export function SubmitOnce({ onDone }: { onDone(): void }) {
  useEffect(() => {
    /* After the fields' own effects: what is sent is what they hold. */
    const timer = setTimeout(() => {
      const form = document.getElementById("recipe-form");
      onDone();
      if (form instanceof HTMLFormElement) form.requestSubmit();
    }, 50);
    return () => clearTimeout(timer);
  }, [onDone]);
  return null;
}
