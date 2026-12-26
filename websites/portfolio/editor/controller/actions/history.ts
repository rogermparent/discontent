"use server";

import type { HistoryOutcome } from "@discontent/cms/git/historyActions";
import { portfolioHistory } from "../history";

/* The history page's buttons; each asks who is signed in first. */

export async function startHistory(): Promise<HistoryOutcome> {
  return portfolioHistory.start();
}

export async function keepOutsideChanges(): Promise<HistoryOutcome> {
  return portfolioHistory.keepOutside();
}

export async function putBackVersion(input: unknown): Promise<HistoryOutcome> {
  return portfolioHistory.putBack(input);
}

export async function setBackup(place: string): Promise<HistoryOutcome> {
  return portfolioHistory.setBackup(place);
}

export async function backUpNow(): Promise<HistoryOutcome> {
  return portfolioHistory.backUp();
}

export async function stopBackup(): Promise<HistoryOutcome> {
  return portfolioHistory.stopBackup();
}
