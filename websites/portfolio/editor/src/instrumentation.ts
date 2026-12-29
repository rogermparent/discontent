/**
 * Next's server-start hook: new saves go to the backup while the editor runs
 * (`@discontent/cms/git/keepHistory`). Nothing happens until a place for one
 * is named on the history page. Never while building, which loads this too.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startBackupWatch } = await import("@discontent/cms/git/keepHistory");
  const { getContentDirectory } =
    await import("@discontent/cms/fs/getContentDirectory");
  startBackupWatch(getContentDirectory);
}
