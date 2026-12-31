/**
 * How many times `agent-measure.ts` runs one ask on one model
 * (`--repeat`, `--repeat-misses`). A file of its own so
 * `test/measureRepeats.test.ts` pins the rule without a model.
 */

/** The fields of a run's line this reads. */
export interface RepeatLine {
  matched?: boolean;
  /** An ask that could not run here (`askSkipped`): no try. */
  skipped?: unknown;
  /** A try that asked the web for something not saved (`savedWeb.ts`): it ran, unscored. */
  unsaved?: boolean;
}

/**
 * Whether the ask gets another run, given the ones it had. `repeat` is the
 * most it gets. With `missesOnly` a pass on the first run ends it, so only
 * an ask that missed is run again, and then all `repeat` times: a miss is
 * scored 0, 1 or 2 of 3, never on the first pass that follows it. A try that
 * is not scored for want of something saved is neither: the model may word its
 * searches as the saved ones the next time, so the ask is tried again, and the
 * first try that is scored decides.
 */
export function runAgain(
  done: readonly RepeatLine[],
  { repeat, missesOnly }: { repeat: number; missesOnly: boolean },
): boolean {
  if (done.length === 0) return true;
  if (done.length >= repeat) return false;
  if (!missesOnly) return true;
  const first = done.find((line) => !line.unsaved);
  if (!first) return true;
  return !first.skipped && first.matched !== true;
}
