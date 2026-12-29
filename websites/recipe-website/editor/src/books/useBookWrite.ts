"use client";

import { useState } from "react";
import type { BookResult } from "recipe-editor/controller/actions/books";

const UNREACHABLE =
  "Couldn't reach the editor. Check the connection and try again.";

/**
 * One form's save: one at a time, what it said, or why it failed with the
 * words still in the form. `run` answers the result only when it worked.
 */
export function useBookWrite() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [said, setSaid] = useState<string>();
  const run = async (write: () => Promise<BookResult>) => {
    if (busy) return undefined;
    setBusy(true);
    setError(undefined);
    setSaid(undefined);
    try {
      const answer = await write();
      if ("ok" in answer) {
        setSaid(answer.said ?? "Saved");
        return answer;
      }
      setError(answer.error);
    } catch {
      setError(UNREACHABLE);
    } finally {
      setBusy(false);
    }
    return undefined;
  };
  return { busy, error, said, run };
}
