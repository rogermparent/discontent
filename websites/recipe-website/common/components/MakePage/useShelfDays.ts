import { useCallback, useState } from "react";
import { shelfKey } from "../../util/freshKeeps";
import type { InventoryDiff } from "./SavedInventory";
import type { ShelfDays } from "./UseFirst";

const FAILED = "The saved list couldn't be updated. Try again.";

/**
 * "Use first"'s two taps on the saved list, each with an Undo that puts the
 * day back too: used up (off the list) and got more (from today). `undefined`
 * where the page has no days: a guest's, and the public site's.
 */
export function useShelfDays(
  days: ShelfDays | undefined,
  write: (diff: InventoryDiff) => Promise<boolean>,
  toast: (
    message: string,
    undo?: () => void,
    options?: { focusUndo?: boolean },
  ) => void,
) {
  const [since, setSince] = useState<Record<string, string>>();
  const [busy, setBusy] = useState(false);
  const setDay = useCallback(
    async (item: string, day?: string): Promise<boolean> => {
      if (!days) return false;
      const answer = await days
        .setDay(item, day)
        .catch(() => ({ error: FAILED }));
      if ("error" in answer) {
        toast(answer.error);
        return false;
      }
      setSince(answer.since);
      return true;
    },
    [days, toast],
  );
  const held = since ?? days?.since;
  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  }, []);
  if (!days || !held) return undefined;
  return {
    days: { ...days, since: held },
    busy,
    onUsedUp: (item: string, from: string) =>
      void run(async () => {
        if (!(await write({ add: [], remove: [item] }))) {
          toast(FAILED);
          return;
        }
        /* Its day goes too: put on again by hand, it is a new one. */
        setSince((current) => {
          const next = { ...(current ?? held) };
          delete next[shelfKey(item)];
          return next;
        });
        toast(
          `Used up the ${item}.`,
          () =>
            void run(async () => {
              if (await write({ add: [item], remove: [] })) {
                await setDay(item, from);
              } else toast(FAILED);
            }),
          { focusUndo: true },
        );
      }),
    onGotMore: (item: string, from: string) =>
      void run(async () => {
        if (!(await setDay(item))) return;
        toast(
          `${item}: from today.`,
          () => void run(() => setDay(item, from).then(() => {})),
          {
            focusUndo: true,
          },
        );
      }),
  };
}
