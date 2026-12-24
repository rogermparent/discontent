/**
 * The commits this process made through the engine, so whoever watches HEAD
 * can tell a write of its own — whose caches the write itself expired — from
 * another process's on the same machine. The index stamp can't: a CLI's or an
 * MCP server's engine write moves it too (`advanceIndexedHead`), and rightly,
 * since it kept the shared indexes in step.
 *
 * On `globalThis`: Next bundles the write path and the instance's watcher
 * apart, and both must see one set. Bounded; the oldest go first.
 */
const LIMIT = 1_000;

const g = globalThis as { __discontentOwnCommits?: Set<string> };

export function noteOwnCommit(commit: string): void {
  const own = (g.__discontentOwnCommits ??= new Set());
  own.add(commit);
  for (const oldest of own) {
    if (own.size <= LIMIT) break;
    own.delete(oldest);
  }
}

export function isOwnCommit(commit: string): boolean {
  return g.__discontentOwnCommits?.has(commit) ?? false;
}
