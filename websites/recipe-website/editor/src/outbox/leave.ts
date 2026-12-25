"use client";

import type { KeptChange } from "recipe-website-common/util/awayChanges";
import { changeText, countText } from "./words";
import { readOutbox } from "./store";

/*
 * Signing out deletes what this device holds (D8), so changes that never
 * reached the editor are sent first, or shown and asked about: `LeaveGuard`
 * does both where it is mounted. `prepareSignOut` asks here.
 */

type Guard = (waiting: readonly KeptChange[]) => Promise<boolean>;
let guard: Guard | undefined;

export function setLeaveGuard(next: Guard): () => void {
  guard = next;
  return () => {
    if (guard === next) guard = undefined;
  };
}

/** True to go on signing out. Never throws. */
export async function askBeforeLeaving(): Promise<boolean> {
  try {
    const { waiting } = await readOutbox();
    if (waiting.length === 0) return true;
    if (guard) return await guard(waiting);
    return window.confirm(
      `Signing out deletes ${countText(waiting.length)} that never reached the editor:\n${waiting
        .map(({ change }) => changeText(change))
        .join("\n")}`,
    );
  } catch {
    return true;
  }
}
