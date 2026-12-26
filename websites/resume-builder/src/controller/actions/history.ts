"use server";

import type { HistoryOutcome } from "@discontent/cms/git/historyActions";
import { resumeHistory } from "../history";

/* The history page's buttons. */

export async function startHistory(): Promise<HistoryOutcome> {
  return resumeHistory.start();
}

export async function keepOutsideChanges(): Promise<HistoryOutcome> {
  return resumeHistory.keepOutside();
}

export async function putBackVersion(input: unknown): Promise<HistoryOutcome> {
  return resumeHistory.putBack(input);
}

export async function setBackup(place: string): Promise<HistoryOutcome> {
  return resumeHistory.setBackup(place);
}

export async function backUpNow(): Promise<HistoryOutcome> {
  return resumeHistory.backUp();
}

export async function stopBackup(): Promise<HistoryOutcome> {
  return resumeHistory.stopBackup();
}
