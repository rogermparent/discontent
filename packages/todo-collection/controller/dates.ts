/**
 * Days and times as a todo keeps them: "2026-12-31", or "2026-12-31T17:00".
 * They have no time zone, as on a calendar on the wall: five o'clock is five
 * o'clock wherever the phone is. Pure, and safe in the browser.
 */

/** A day, with or without a time on it. */
export type Stamp = string;

/**
 * How a todo comes round again, as org mode writes it. "++1w": a week after its
 * date, however late it was done. ".+1w": a week after it was done.
 */
export type Repeat = string;

export const UNITS = { d: "day", w: "week", m: "month", y: "year" } as const;
export type Unit = keyof typeof UNITS;

export interface RepeatParts {
  every: number;
  unit: Unit;
  /** Counted from the day it was done, and not from its date. */
  fromDone: boolean;
}

const STAMP = /^(\d{4})-(\d\d)-(\d\d)(?:T([01]\d|2[0-3]):[0-5]\d)?$/;
const REPEAT = /^(\+\+|\.\+)([1-9]\d?\d?)([dwmy])$/;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

const two = (number: number) => String(number).padStart(2, "0");
const DAY_MS = 24 * 60 * 60 * 1000;

export const dayOf = (stamp: Stamp) => stamp.slice(0, 10);
export const timeOf = (stamp: Stamp) => stamp.slice(11);
export const stampOf = (day: string, time: string): Stamp =>
  day && time ? `${day}T${time}` : day;

const numberOf = (day: string) => Date.parse(`${dayOf(day)}T00:00Z`) / DAY_MS;
const dayAt = (number: number) =>
  new Date(number * DAY_MS).toISOString().slice(0, 10);

/** Today where this runs, which for a page is where the person is. */
export function dayHere(at = new Date()): string {
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

/** A day that is on the calendar: not February 30. */
export function isStamp(text: string): boolean {
  if (!STAMP.test(text)) return false;
  const number = numberOf(text);
  return !Number.isNaN(number) && dayAt(number) === dayOf(text);
}

export const daysFrom = (from: string, to: string) =>
  numberOf(to) - numberOf(from);
export const addDays = (day: string, days: number) =>
  dayAt(numberOf(day) + days);
/** 0 for Sunday. */
export const weekdayOf = (day: string) =>
  new Date(numberOf(day) * DAY_MS).getUTCDay();

/** A month after January 31 is the last day of February. */
export function addTo(day: string, count: number, unit: Unit): string {
  if (unit === "d") return addDays(day, count);
  if (unit === "w") return addDays(day, count * 7);
  const [year, month, date] = dayOf(day).split("-").map(Number);
  const months = year * 12 + month - 1 + count * (unit === "y" ? 12 : 1);
  const [y, m] = [Math.floor(months / 12), months % 12];
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return `${y}-${two(m + 1)}-${two(Math.min(date, last))}`;
}

export function repeatParts(repeat?: Repeat): RepeatParts | undefined {
  const [, kind, every, unit] = REPEAT.exec(repeat ?? "") ?? [];
  return every
    ? { every: Number(every), unit: unit as Unit, fromDone: kind === ".+" }
    : undefined;
}
export const repeatOf = ({ every, unit, fromDone }: RepeatParts): Repeat =>
  `${fromDone ? ".+" : "++"}${every}${unit}`;

/** What a todo's dates are after it was done on a day, its others moved along. */
export function nextDates(
  dates: { scheduled?: Stamp; deadline?: Stamp; repeat?: Repeat },
  on: string,
): { scheduled?: Stamp; deadline?: Stamp } | undefined {
  const parts = repeatParts(dates.repeat);
  const main = dates.deadline ?? dates.scheduled;
  if (!parts || !main) return undefined;
  const { every, unit, fromDone } = parts;
  let next = addTo(fromDone ? on : main, every, unit);
  /* Counted from its first date each time, so the 31st doesn't drift. */
  for (let times = 2; !fromDone && next <= dayOf(on) && times < 5000; times++) {
    next = addTo(main, every * times, unit);
  }
  const days = daysFrom(main, next);
  const moved = (stamp?: Stamp) =>
    stamp && stampOf(addDays(stamp, days), timeOf(stamp));
  const [scheduled, deadline] = [moved(dates.scheduled), moved(dates.deadline)];
  return { ...(scheduled && { scheduled }), ...(deadline && { deadline }) };
}

/* --- in words. In English and not the device's way, as all of the page is. --- */

/** "5 PM", "5:30 PM". */
function timeWords(time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}${minute ? `:${two(minute)}` : ""} ${hour < 12 ? "AM" : "PM"}`;
}

/** "Thu, Dec 31", with the year where it isn't this one. */
export function dayWords(day: string, today?: string): string {
  const [year, month, date] = dayOf(day).split("-").map(Number);
  const other = today && !today.startsWith(String(year)) ? `, ${year}` : "";
  return `${WEEKDAYS[weekdayOf(day)]}, ${MONTHS[month - 1]} ${date}${other}`;
}

/** "Today", "Tomorrow", "Yesterday", "Thu" this week, and then the date. */
export function nearWords(day: string, today: string): string {
  if (!today) return dayWords(day);
  const days = daysFrom(today, day);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return days > 1 && days < 7 ? WEEKDAYS[weekdayOf(day)] : dayWords(day, today);
}

/** `nearWords`, with the time. Without a `today`, always the date. */
export function stampWords(stamp: Stamp, today = ""): string {
  const time = timeOf(stamp);
  const day = nearWords(dayOf(stamp), today);
  return time ? `${day} ${timeWords(time)}` : day;
}

/** "every week", "every 3 days after it’s done". */
export function repeatWords(repeat?: Repeat): string {
  const parts = repeatParts(repeat);
  if (!parts) return "";
  const { every, unit, fromDone } = parts;
  const often =
    every === 1 ? `every ${UNITS[unit]}` : `every ${every} ${UNITS[unit]}s`;
  return fromDone ? `${often} after it’s done` : often;
}
