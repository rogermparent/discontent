"use client";

import { createContext, useContext } from "react";
import type { AwayChange } from "../util/awayChanges";

/**
 * What an add does when the editor can't be reached (`docs/away-changes.md`).
 * Only the installed editor provides one: it keeps the change on the device
 * and sends it later. Without one (the public site, a guest) an add that fails
 * says so, as ever.
 */
export interface AwayAdds {
  /** This page is shown without the editor: what only it can do is off. */
  away: boolean;
  /**
   * `send` with the change's id, or, when the editor doesn't answer, the
   * change kept and the line that says so. Throws when it can't be kept.
   */
  through<T>(
    change: AwayChange,
    send: (id: string) => Promise<T>,
  ): Promise<T | Kept>;
}

export interface Kept {
  /** What to say: the change is on this device. */
  kept: string;
}

export function isKept(answer: unknown): answer is Kept {
  return (
    typeof answer === "object" &&
    answer !== null &&
    typeof (answer as Kept).kept === "string"
  );
}

export const AwayAddsContext = createContext<AwayAdds | undefined>(undefined);

export function useAwayAdds(): AwayAdds | undefined {
  return useContext(AwayAddsContext);
}
