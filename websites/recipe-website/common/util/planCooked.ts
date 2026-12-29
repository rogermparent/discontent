/**
 * What a plan's page is told of the cooked log (72a): its shapes. Apart from
 * `cookedEntry.ts`, the log's own words, because the plan page is the
 * export's too: there it is handed none of this, and
 * `test/exportInventoryGuard.test.ts` pins that nothing it reaches knows the
 * log.
 */

/** What a plan's page says of a dish (72a): when it was last made, and the note. */
export interface CookedBefore {
  /** The newest cooking's day. */
  last: string;
  times: number;
  /** The newest note, whichever cooking it was left on. */
  note?: string;
}

/** One tick a plan has in the log: its row, and the recipe that was cooked. */
export interface LoggedTick {
  recipe: string;
  /** The row's key (`tickKeys`). */
  row: string;
}
