/**
 * The month's Claude spend in a sentence (65d) — for Settings › Tools and
 * `/jobs`. Its own module with type imports only, so the jobs board (a
 * client component) can say it without loading the ledger's file code.
 */
import type { MonthSpend } from "./claudeLedger";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "December 2026" from `"2026-12"`. */
export function monthName(month: string): string {
  const [year, number] = month.split("-").map(Number);
  return `${MONTH_NAMES[number - 1] ?? month} ${year}`;
}

/**
 * "Claude spend in December 2026: about $1.23, over 14 jobs." — counted
 * from a day inside the month when the ledger began then ("… (counted
 * from 16 December): …"), and said as the kept jobs' only before its
 * first write.
 */
export function monthSpendWords(spend: MonthSpend): string {
  const name = monthName(spend.month);
  const from = spend.keptOnly
    ? " (from the jobs kept)"
    : spend.sinceDay !== undefined
      ? ` (counted from ${spend.sinceDay} ${name.split(" ")[0]})`
      : "";
  if (!(spend.usd > 0)) return `No Claude spend in ${name}${from}.`;
  const amount =
    spend.usd < 0.01 ? "under $0.01" : `about $${spend.usd.toFixed(2)}`;
  return `Claude spend in ${name}${from}: ${amount}, over ${spend.jobs} ${spend.jobs === 1 ? "job" : "jobs"}.`;
}
