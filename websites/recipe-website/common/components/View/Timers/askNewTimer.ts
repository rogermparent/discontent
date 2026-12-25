/**
 * Opens the "New timer" sheet (`NewTimer.tsx`) from anywhere on the page: the
 * menu and search's Actions are outside the kitchen that holds it.
 */
export const NEW_TIMER = "kitchen:new-timer";

export const askNewTimer = () => window.dispatchEvent(new Event(NEW_TIMER));
