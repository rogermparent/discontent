import type { JoinClash } from "@discontent/cms/git/joinCopies";

/** What `/api/sync` answers. */
export interface SyncAnswer {
  state: "synced" | "clash" | "unreachable" | "busy" | "refused";
  /** The save this copy is at now. */
  head: string | null;
  unsent: number;
  offline: boolean;
  clashes?: JoinClash[];
  message?: string;
}
