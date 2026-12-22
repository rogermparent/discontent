/** Kitchen timers running or paused on the page: leaving it would lose them. */
export function timersRunning(): boolean {
  return (
    document.querySelector(
      '[data-timer-status="running"], [data-timer-status="paused"]',
    ) !== null
  );
}
