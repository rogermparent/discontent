/**
 * Whether the page on screen holds typing that leaving it would drop (70e),
 * framework-free. Only the live tab runs (D1), and a page remembers only
 * what it was taught to keep (70c, and a form's drafts, 70d), so for the rest
 * a switch asks first. It can't know what a form has saved, so it errs
 * towards asking.
 *
 * - Fields whose draft is kept are marked `data-draft-kept`: typing there is
 *   no reason to ask, and neither is a press anywhere on their page.
 * - On another form page, any typing counts, and a press in the form or a
 *   dialog.
 * - On every page, a text field that says something else than it did.
 * - A page that knows it holds unsaved work says so with `data-holds-work`.
 * - What 70c keeps is marked `data-shell-kept`; a search field is no work.
 */

const DRAFT_KEPT = "[data-draft-kept]";
const NOT_WORK =
  '[data-shell-kept], [data-draft-kept], [role="search"], [type="search"], [cmdk-root], header.sticky-chrome';
const HOLDS_WORK = "[data-holds-work]";
const IN_FORM = 'form, [data-slot="dialog-content"]';
/** What a press changes inside a form; Save and links are not changes. */
const PRESSES =
  'button:not([type="submit"]), [role="option"], [role="switch"], [role="checkbox"], [role="radio"]';

const said = (field: Element): string =>
  "value" in field ? String(field.value) : (field.textContent ?? "");

/** What the field said before the edit whose event is only now arriving. */
const saidBefore = (field: Element): string =>
  "defaultValue" in field ? String(field.defaultValue) : "";

export type Work = {
  /** Leaving now would drop something. */
  held(): boolean;
  /** The page changed, or its work may go. */
  clear(): void;
  stop(): void;
};

export function watchWork(
  win: Window & typeof globalThis,
  /** The page on screen is a form. */
  onForm: () => boolean,
): Work {
  let changed = false;
  const fields = new Map<Element, string>();

  /** A form that keeps nothing by itself: anything done in it may be lost. */
  const loose = () => onForm() && !win.document.querySelector(DRAFT_KEPT);

  const fieldOf = (event: Event) => {
    const target = event.target;
    return target instanceof win.Element && !target.closest(NOT_WORK)
      ? target
      : null;
  };
  const onBefore = (event: Event) => {
    const field = fieldOf(event);
    if (field && !fields.has(field)) fields.set(field, said(field));
  };
  const onInput = (event: Event) => {
    const field = fieldOf(event);
    if (!field) return;
    if (loose()) changed = true;
    else if (
      !fields.has(field) &&
      /* A ticked box or a chosen option takes effect as it is made. */
      field.matches(
        "textarea, [contenteditable], input:not([type]), input:is([type=text], [type=number], [type=url], [type=email], [type=tel], [type=password], [type=date], [type=time])",
      )
    ) {
      fields.set(field, saidBefore(field));
    }
  };
  const onPress = (event: Event) => {
    const target = fieldOf(event);
    if (target?.closest(PRESSES) && target.closest(IN_FORM) && loose()) {
      changed = true;
    }
  };

  const listeners = [
    ["beforeinput", onBefore],
    ["input", onInput],
    ["change", onInput],
    ["drop", onInput],
    ["click", onPress],
  ] as const;
  for (const [type, listener] of listeners) {
    win.addEventListener(type, listener, true);
  }
  return {
    held() {
      if (changed || win.document.querySelector(HOLDS_WORK)) return true;
      for (const [field, was] of fields) {
        if (!field.isConnected) fields.delete(field);
        else if (said(field) !== was) return true;
      }
      return false;
    },
    clear() {
      changed = false;
      fields.clear();
    },
    stop() {
      for (const [type, listener] of listeners) {
        win.removeEventListener(type, listener, true);
      }
    },
  };
}
