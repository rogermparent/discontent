/**
 * Runs a write's `alongside` hook (slug refs): the records the write implies,
 * inside its lock, their paths joining its commit. Never fatal — a hook that
 * throws is a warning and the write commits without its paths (Db6, as
 * `onRename`).
 */
export async function runAlongside(
  alongside: ((contentDirectory: string) => Promise<string[]>) | undefined,
  contentDirectory: string,
  { label, touchedPaths }: { label: string; touchedPaths: string[] },
): Promise<string[]> {
  if (!alongside) return [];
  try {
    touchedPaths.push(...(await alongside(contentDirectory)));
    return [];
  } catch (error) {
    const message = `The records written alongside failed, so they are not in this commit: ${error instanceof Error ? error.message : String(error)}`;
    console.warn(`${label}: ${message}`);
    return [message];
  }
}
