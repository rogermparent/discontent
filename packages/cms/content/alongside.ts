import type { AlongsideHook, AlongsideWrite } from "./types";

/**
 * Runs a write's `alongside` hook (slug refs) inside its lock, before the
 * item is written. Fatal: the hook rolls back its own partial work before it
 * throws, and the throw stops the write before it touches anything.
 */
export async function runAlongside<TData>(
  alongside: AlongsideHook<TData> | undefined,
  contentDirectory: string,
  data: TData,
): Promise<AlongsideWrite<TData> | undefined> {
  if (!alongside) return undefined;
  return alongside(contentDirectory, data);
}

/**
 * A write that failed after its hook ran: take the hook's records back, so
 * the failure leaves no record of a tag the item never got. Its own failure
 * is only logged — the write's error is the one to answer.
 */
export async function undoAlongside<TData>(
  written: AlongsideWrite<TData> | undefined,
  label: string,
): Promise<void> {
  if (!written?.undo) return;
  try {
    await written.undo();
  } catch (error) {
    console.warn(
      `${label}: taking back the records written alongside failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
