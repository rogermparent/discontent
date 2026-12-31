/**
 * Next's server-start hook: says at once, and not at the first page, that the
 * private folder is somewhere it could be published from. Never while
 * building, which loads this too.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { privateFolder } = await import("../controller/privateFolder");
  privateFolder();
}
