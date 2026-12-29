/**
 * Next's server-start hook. Starts the instance's background work (epic 28:
 * the ref watcher, D12's reindex, the workstation's sync runner, a mirror's
 * pings) — see `controller/instance/start.ts`.
 *
 * Node runtime only, and never while building: `next build` loads this file
 * too, and a build must not start watching or syncing anything.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  /*
   * Pages stop waiting for new photos' copies: `/image` makes one a browser
   * asks for. A photo found unreadable is on pages already drawn, so those are
   * drawn again. Not in a build, which waits for every copy.
   */
  try {
    const { makePhotoCopiesBehind } =
      await import("recipe-website-common/controller/photoCopies");
    const { refreshEditor } = await import("../controller/instance/refresh");
    makePhotoCopiesBehind(() => void refreshEditor());
  } catch (error) {
    console.error("[photos] pages will wait for photo copies:", error);
  }
  const { startInstance } = await import("../controller/instance/start");
  try {
    await startInstance();
  } catch (error) {
    console.error("[instance] failed to start:", error);
  }
  /*
   * Epic 37 (D5): jobs a dead process left `queued`/`running` become
   * `interrupted`, and the store is pruned (D1). Housekeeping only.
   */
  try {
    const { maintainJobs } = await import("../controller/jobs/run");
    await maintainJobs();
  } catch (error) {
    console.error("[jobs] boot sweep failed:", error);
  }
  /*
   * 37b (D6 amended): with a GPU release hook set, the editor keeps it for
   * the machine — it closes a spell a CLI run began and did not outlive.
   */
  try {
    const { startGpuKeeper } = await import("../controller/jobs/gpuHooks");
    startGpuKeeper();
  } catch (error) {
    console.error("[queue] GPU keeper failed to start:", error);
  }
  /*
   * 69n: kitchen timers' pushes survive a restart — what came due while the
   * editor was down is sent now (not over ten minutes late), and the clock
   * is armed for the next. The same for a dinner's steps to start. Only with
   * push set up. So is the watch for imports a terminal finishes.
   */
  try {
    const { pushEnabled } = await import("../controller/push/config");
    if (pushEnabled()) {
      const { timerClock } = await import("../controller/push/timers");
      await timerClock().start();
      const { dinnerPushes } = await import("../controller/push/dinners");
      await dinnerPushes().start();
      const { watchTerminalImports } =
        await import("../controller/push/terminalImports");
      await watchTerminalImports();
    }
  } catch (error) {
    console.error("[push] timer clock failed to start:", error);
  }
  /*
   * A bar left open for guests (`docs/drinks-menu.md`) answers again, on the
   * code they have. Nothing listens when none is open.
   */
  try {
    const { resumeBar } = await import("../controller/bar");
    await resumeBar();
  } catch (error) {
    console.error("[bar] failed to open again:", error);
  }
}
