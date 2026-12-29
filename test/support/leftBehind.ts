import { withWriteLock } from "@discontent/cms/git/writeLock";

/** What the next save does before its own work. */
export const nextWrite = (contentDirectory: string): Promise<void> =>
  withWriteLock(contentDirectory, "the next write", async () => {});

/**
 * Whether a save that was stopped left undo notes for good. One that could
 * not delete its own, when it was over, leaves them to the next write, which
 * has to clear them and change nothing else.
 */
export async function leftBehind(
  contentDirectory: string,
  leftovers: (contentDirectory: string) => string[],
  stateOf: (contentDirectory: string) => string[] | Promise<string[]>,
): Promise<boolean> {
  if (leftovers(contentDirectory).length === 0) return false;
  const state = JSON.stringify(await stateOf(contentDirectory));
  await nextWrite(contentDirectory);
  return (
    leftovers(contentDirectory).length > 0 ||
    JSON.stringify(await stateOf(contentDirectory)) !== state
  );
}
