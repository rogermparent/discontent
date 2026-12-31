/** Kitchen timers running or paused: a page that reloads by itself waits. */
export function timersRunning(): boolean {
  return (
    document.querySelector(
      '[data-timer-status="running"], [data-timer-status="paused"]',
    ) !== null
  );
}
