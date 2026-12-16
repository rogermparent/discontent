/**
 * 64b: what must be safe before a new version of the app takes over. A page
 * with work only it holds — the shopping list's outbox writes, a clear in
 * its Undo window — registers a guard; the service worker's registrar runs
 * them all before it lets a waiting worker activate or reloads the page.
 */
const guards = new Set<() => Promise<void>>();

/** Add a guard; the answer removes it. */
export function registerUpdateGuard(guard: () => Promise<void>): () => void {
  guards.add(guard);
  return () => {
    guards.delete(guard);
  };
}

/** Run every guard; one that fails does not stop the others. */
export async function runUpdateGuards(): Promise<void> {
  await Promise.all([...guards].map((guard) => guard().catch(() => undefined)));
}
