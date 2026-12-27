/** Timers that were counting when the app stopped go on. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { homeTimers } = await import("./todo/timers");
  await homeTimers().board.start();
}
