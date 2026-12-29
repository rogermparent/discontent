/** One photo of an index page, as the book's page shows it. */
export type BookReading = {
  /** The job that reads it. */
  job: string;
  /** The photo's file name. */
  photo: string;
  /** Who it was given to. */
  model: "local" | "claude";
} & (
  | { state: "waiting" | "reading" }
  | {
      state: "read";
      found: number;
      added: number;
      check: number;
      warning?: string;
    }
  | { state: "failed"; why: string }
);
