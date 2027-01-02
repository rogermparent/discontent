/**
 * A dated plan as calendar text (iCalendar, RFC 5545): one all-day event for
 * each day it has dishes on, with the dishes, and, when asked, one for each
 * day some of it has to be started ahead.
 *
 * - **A day is only ever one the plan states** (`rowDays`). A plan with none
 *   makes no events; a dish without one in a plan that has others is named in
 *   the first event, so it isn't lost.
 * - **All day, and free.** A plan says a day and seldom an hour, so the
 *   events carry no time, no time zone and no alarm, and don't mark the day
 *   as busy.
 * - **The ids hold still** (`uid`): the plan's first slug and how many days
 *   after the plan's own date the event falls. Adding the plan again after an
 *   edit, a rename or a new date replaces the events, in a calendar that
 *   goes by ids, rather than doubling them.
 *
 * Pure, and safe in the browser: the page asks `planCalendarOffer` what it
 * can offer. The clock is passed in.
 */
import { planDay } from "../controller/homepagePlans";
import { addDays, dayKey, daysBetween, parseDayKey } from "./holidays";
import {
  planPrep,
  prepByDay,
  prepNote,
  prepWords,
  rowDays,
} from "./planCalendar";
import { isLeftoverRow } from "./planDayItems";
import {
  readLabel,
  scaleBadge,
  type PlanPageData,
  type PlanRowView,
} from "./planPage";

/** What the calendar is made from: the plan page's own data. */
export type IcsPlan = Pick<
  PlanPageData,
  "slug" | "name" | "date" | "holiday" | "rows" | "days"
> & {
  /** The slugs it was renamed away from, oldest first (`Group.formerSlugs`). */
  formerSlugs?: readonly string[];
};

export interface PlanEvent {
  uid: string;
  /** The day, `YYYY-MM-DD`. */
  day: string;
  title: string;
  /** The event's notes, a line each. */
  lines: string[];
}

export interface PlanEventOptions {
  /** Now, ms: a date set by hand to a time of day counts while it is ahead. */
  now?: number;
  /** Also the days to start a thaw, a marinade or a long chill. */
  prep?: boolean;
}

/** Dishes a day's title names before "and 2 more". */
const TITLE_DISHES = 2;

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function when(plan: IcsPlan) {
  return {
    date: plan.date,
    ...(plan.holiday?.rule ? { rule: plan.holiday.rule } : {}),
  };
}

/** "Chili", or nothing for a row whose recipe is gone. */
function rowName(row: PlanRowView): string | undefined {
  return row.recipe?.name ?? row.group?.name;
}

/** "Dinner: Linzer Cookies (pistachios, 2×): make the dough first". */
function rowLine(row: PlanRowView, leftovers: boolean): string | undefined {
  const name = rowName(row);
  if (!name) return undefined;
  const { item } = row;
  const slot = item.meal?.trim() || readLabel(item.label ?? "").rest;
  const about = [
    leftovers ? "leftovers" : undefined,
    row.variation?.label,
    leftovers ? undefined : scaleBadge(item.scale),
  ].filter(Boolean);
  const dish = about.length > 0 ? `${name} (${about.join(", ")})` : name;
  const note = item.note?.replace(/\s+/g, " ").trim();
  return `${slot ? `${capital(slot)}: ` : ""}${dish}${note ? `. ${note}` : ""}`;
}

/** The plan's rows in the order they are eaten: a whole-day plan's by meal. */
function rowOrder(plan: IcsPlan): number[] {
  const byMeal = (plan.days?.days ?? []).flatMap(({ meals }) =>
    meals.flatMap(({ rows }) => rows),
  );
  const seen = new Set(byMeal);
  return [...byMeal, ...plan.rows.map((_, i) => i).filter((i) => !seen.has(i))];
}

/** "Chili, Cornbread and 2 more": each dish once. */
function dayTitle(names: readonly string[]): string {
  const dishes = [...new Set(names)];
  const more = dishes.length - TITLE_DISHES;
  /* "and 1 more" says less than the dish's name does. */
  if (more <= 1) return dishes.join(", ");
  return `${dishes.slice(0, TITLE_DISHES).join(", ")} and ${more} more`;
}

/** What the plan's calendar file can hold: its days, and the work before them. */
export interface PlanCalendarOffer {
  /** Some of it has to be started on an earlier day. */
  prep: boolean;
}

/** What to offer on the plan's page; nothing for a plan with no day set. */
export function planCalendarOffer(
  plan: IcsPlan,
  now: number = Date.now(),
): PlanCalendarOffer | undefined {
  const days = planEvents(plan, { now }).length;
  return days > 0
    ? { prep: planEvents(plan, { now, prep: true }).length > days }
    : undefined;
}

/** The plan's events, earliest first. */
export function planEvents(
  plan: IcsPlan,
  { now, prep = false }: PlanEventOptions = {},
): PlanEvent[] {
  const items = plan.rows.map(({ item }) => item);
  const days = rowDays(when(plan), items, now);
  const base = parseDayKey(planDay(plan.date));
  const id = plan.formerSlugs?.[0] ?? plan.slug;
  const uid = (day: string, kind: "plan" | "prep") =>
    `${kind}-${encodeURIComponent(id)}-${daysBetween(base, parseDayKey(day))}@recipe-website`;

  const byDay = new Map<string, { names: string[]; lines: string[] }>();
  const noDay: string[] = [];
  for (const index of rowOrder(plan)) {
    const row = plan.rows[index];
    const name = rowName(row);
    const line = rowLine(row, isLeftoverRow(row.item, items));
    if (!name || !line) continue;
    const day = days[index];
    if (!day) {
      noDay.push(name);
      continue;
    }
    const on = byDay.get(day) ?? { names: [], lines: [] };
    on.names.push(name);
    on.lines.push(line);
    byDay.set(day, on);
  }
  if (byDay.size === 0) return [];

  const several = byDay.size > 1;
  const meals = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, { names, lines }], index): PlanEvent => ({
      uid: uid(day, "plan"),
      day,
      title: several ? dayTitle(names) : plan.name,
      lines: [
        ...(several ? [plan.name] : []),
        ...lines,
        ...(index === 0 && noDay.length > 0
          ? [`No day set: ${noDay.join(", ")}`]
          : []),
      ],
    }));
  if (!prep) return meals;

  /* What fits on the day it is eaten is that day's, and is said there. */
  const ahead = prepByDay(
    planPrep(when(plan), plan.rows, now).filter(
      ({ start, eat }) => start < eat,
    ),
  ).map(({ day, tasks }): PlanEvent => ({
    uid: uid(day, "prep"),
    day,
    title: `Start today: ${dayTitle(tasks.map(({ recipe }) => recipe.name))}`,
    lines: [
      `For ${plan.name}`,
      ...tasks.map(({ recipe, step }) => {
        const note = prepNote(step);
        return `${recipe.name}: ${prepWords(step)}${note ? ` (${note})` : ""}`;
      }),
    ],
  }));
  return [...meals, ...ahead].sort((a, b) => a.day.localeCompare(b.day));
}

// --- the text -------------------------------------------------------------------

/** A text value: its separators escaped, its control characters gone. */
function escapeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
    .replace(/([\\;,])/g, "\\$1")
    .replace(/\n/g, "\\n");
}

/** One line, folded at 75 octets, never inside a character. */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  const out: string[] = [];
  let part = "";
  let size = 0;
  for (const character of line) {
    const bytes = encoder.encode(character).length;
    if (size + bytes > 75) {
      out.push(part);
      /* The next line's leading space counts. */
      part = " ";
      size = 1;
    }
    part += character;
    size += bytes;
  }
  return [...out, part].join("\r\n");
}

function compact(day: string): string {
  return day.replace(/-/g, "");
}

/** `20261225T041500Z`. */
function stamp(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
}

/**
 * The events as an iCalendar file. `now` stamps them, and numbers this
 * version of them (`SEQUENCE`), so the newest one added wins. `url` is the
 * plan's page, for each event.
 */
export function planIcs(
  events: readonly PlanEvent[],
  { now, url }: { now: number; url?: string },
): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//recipe-website//Meal plan//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    ...events.flatMap(({ uid, day, title, lines: notes }) => [
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTAMP:${stamp(now)}`,
      `SEQUENCE:${Math.max(0, Math.floor(now / 60_000))}`,
      `DTSTART;VALUE=DATE:${compact(day)}`,
      /* The day after: an all-day event's end is not part of it. */
      `DTEND;VALUE=DATE:${compact(dayKey(addDays(parseDayKey(day), 1)))}`,
      `SUMMARY:${escapeText(title)}`,
      `DESCRIPTION:${escapeText([...notes, ...(url ? ["", url] : [])].join("\n"))}`,
      ...(url ? [`URL:${url}`] : []),
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
