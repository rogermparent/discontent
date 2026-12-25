import type { CalendarDay } from "./holidays";

/**
 * The IANA time zone `value` names ("America/New_York"), trimmed, or
 * `undefined` for anything `Intl` can't use: a settings file edited by hand
 * must not fail a page.
 */
export function parseTimeZone(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const zone = value.trim();
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
}

/** The zone this process runs in: `TZ`, else the machine's. */
export function systemTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** The calendar day of an instant in `timeZone` (this process's without). */
export function dayInZone(ms: number, timeZone?: string): CalendarDay {
  const key = timeZone ?? "";
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      calendar: "gregory",
      numberingSystem: "latn",
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
    formatters.set(key, formatter);
  }
  const parts = formatter.formatToParts(Number.isFinite(ms) ? ms : 0);
  const part = (type: string) =>
    Number(parts.find((each) => each.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day") };
}
