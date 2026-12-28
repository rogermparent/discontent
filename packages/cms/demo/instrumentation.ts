/**
 * `DEMO_STORE=sqlite` runs the demo with its records and lists in SQLite
 * instead of files, git and LMDB: the same pages, the same types, and the
 * same tests (`pnpm e2e-sqlite`).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.DEMO_STORE !== "sqlite") return;
  const { keepInSqlite } = await import("@discontent/cms/store/sqlite");
  keepInSqlite();
}
