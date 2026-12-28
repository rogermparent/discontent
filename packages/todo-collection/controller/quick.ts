/**
 * A todo typed in one line, with what is attached to it in the line: "Laundry
 * every sat washer:1h15m dryer:55m #home". It understands what people type on a
 * phone, and org mode's own way: ":home:", "[#A]", "DEADLINE: <2026-12-31 Thu
 * +1w>". It says what it took, so a person sees that before it is added and can
 * have any of it stay words. Pure.
 */
import { tagOf, type Attached } from "./attached";
import {
  addDays,
  dayWords,
  isStamp,
  repeatOf,
  repeatWords,
  stampOf,
  stampWords,
  weekdayOf,
  type Unit,
} from "./dates";

export interface QuickPart {
  /** As it was typed. */
  typed: string;
  /** What it means. */
  words: string;
  field: "timers" | "tags" | "priority" | "scheduled" | "deadline" | "repeat";
}

export interface Quick {
  title: string;
  attached: Attached;
  parts: QuickPart[];
}

const START = String.raw`(?<=^|\s)`;
const END = String.raw`(?=$|[\s,.;!?])`;
const WEEKDAY =
  "sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?";
const MONTH =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const DATE = String.raw`today|tonight|tomorrow|${WEEKDAY}|(?:${MONTH})\.?\s\d{1,2}(?:st|nd|rd|th)?|\d{1,2}(?:st|nd|rd|th)?\s(?:${MONTH})|\d{4}-\d\d-\d\d|\d{1,2}\/\d{1,2}`;
const TIME = String.raw`\d{1,2}(?::\d\d)?\s?[ap]m|\d{1,2}:\d\d`;
const WHEN = String.raw`(?<date>${DATE})(?:,?\s(?:at\s)?(?<time>${TIME}))?`;
const pattern = (source: string) => new RegExp(START + source + END, "giu");

const ORG =
  /(DEADLINE|SCHEDULED):\s*<(\d{4}-\d\d-\d\d)(?:\s+(?!\d)[^\s>]+)?(?:\s+(\d{1,2}:\d\d))?(?:\s+(\+\+|\.\+|\+)(\d+)([dwmy]))?[^>]*>/g;
const PRIORITY = /\[#([ABC])\]/g;
const EVERY = pattern(
  String.raw`every\s(?:(?<other>other|\d{1,3})\s)?(?<unit>day|week|month|year|${WEEKDAY})s?`,
);
const BY = pattern(String.raw`(?:by|due)\s${WHEN}`);
const ON = pattern(String.raw`(?:on|from)\s${WHEN}`);
const BARE = pattern(
  String.raw`(?<date>today|tonight|tomorrow)(?:\s(?:at\s)?(?<time>${TIME}))?`,
);
const ORG_TAGS = /(?<=^|\s):((?:[\p{L}\p{N}_@%-]+:)+)(?=$|\s)/gu;
const TAG = pattern(String.raw`#(\p{L}[\p{L}\p{N}_@%-]*)`);
const LENGTH = pattern(
  String.raw`(?:(?<name>\p{L}[\p{L}\p{N}_-]*):)?(?:(?<hours>\d{1,2})\s?(?:h|hrs?|hours?)(?:\s?(?<rest>\d{1,2})\s?(?:m|min|mins|minutes)?)?|(?<minutes>\d{1,3})\s?(?:m|min|mins|minutes))`,
);

const two = (text: string | number) => String(text).padStart(2, "0");
const indexIn = (names: string, name: string) =>
  names.split(" ").indexOf(name.slice(0, 3).toLowerCase());
const weekdayIn = (name: string) =>
  indexIn("sun mon tue wed thu fri sat", name);
const monthIn = (name: string) =>
  indexIn("jan feb mar apr may jun jul aug sep oct nov dec", name);

/** The first one on or after a day. */
const nextWeekday = (from: string, weekday: number) =>
  addDays(from, (weekday - weekdayOf(from) + 7) % 7);

/** The day some words say, seen from today; undefined for no such day. */
function dayFrom(said: string, today: string): string | undefined {
  const text = said.toLowerCase();
  if (text === "today" || text === "tonight") return today;
  if (text === "tomorrow") return addDays(today, 1);
  /* "By Friday", said on a Friday, is the one after. */
  if (weekdayIn(text) >= 0 && !/\d/.test(text)) {
    return nextWeekday(addDays(today, 1), weekdayIn(text));
  }
  let day: string;
  if (/^\d{4}/.test(text)) {
    day = text;
  } else {
    const [month, date] = text.includes("/")
      ? text.split("/").map(Number)
      : [
          monthIn(/[a-z]{3,}/.exec(text.replace(/\d+(st|nd|rd|th)/, ""))![0]) +
            1,
          Number(/\d+/.exec(text)![0]),
        ];
    const inYear = (year: number) => `${year}-${two(month)}-${two(date)}`;
    const year = Number(today.slice(0, 4));
    day = inYear(year) < today ? inYear(year + 1) : inYear(year);
  }
  return isStamp(day) ? day : undefined;
}

function timeFrom(said = ""): string {
  const [, hour, minute = "00", half] =
    /^(\d{1,2})(?::(\d\d))?\s?([ap])?m?$/i.exec(said) ?? [];
  if (!hour) return "";
  const hours = half
    ? (Number(hour) % 12) + (half.toLowerCase() === "p" ? 12 : 0)
    : Number(hour);
  return hours < 24 && Number(minute) < 60 && !(half && Number(hour) > 12)
    ? `${two(hours)}:${minute}`
    : "";
}

/** A line as a todo. What is in `asWords`, as it was typed, stays words. */
export function readQuick(
  line: string,
  today: string,
  asWords: readonly string[] = [],
): Quick {
  let left = line;
  const attached: Attached = {};
  const parts: QuickPart[] = [];
  const take = (
    from: RegExp,
    read: (
      match: RegExpExecArray,
    ) => Omit<QuickPart, "typed">[] | Omit<QuickPart, "typed"> | undefined,
  ) => {
    for (const match of line.matchAll(from)) {
      const typed = match[0];
      /* Taken already, as part of something longer. */
      if (left.slice(match.index, match.index + typed.length) !== typed) {
        continue;
      }
      if (asWords.includes(typed)) continue;
      const found = [read(match) ?? []].flat();
      if (found.length === 0) continue;
      parts.push(...found.map((part) => ({ typed, ...part })));
      left =
        left.slice(0, match.index) +
        "\0".repeat(typed.length) +
        left.slice(match.index + typed.length);
    }
  };
  const setRepeat = (repeat: string) => {
    attached.repeat = repeat;
    return {
      field: "repeat",
      words: `Repeats ${repeatWords(repeat)}`,
    } as const;
  };
  const setDay = (
    field: "scheduled" | "deadline",
    day: string | undefined,
    time: string,
  ) => {
    if (!day || attached[field]) return undefined;
    attached[field] = stampOf(day, time);
    const words = stampWords(attached[field], today);
    return {
      field,
      words: `${field === "deadline" ? "Due" : "On"} ${words.replace(/^(Today|Tomorrow)/, (word) => word.toLowerCase())}`,
    } as const;
  };

  take(ORG, ([, kind, day, time, how, every, unit]) => {
    const field = kind === "DEADLINE" ? "deadline" : "scheduled";
    const set = setDay(
      field,
      isStamp(day) ? day : undefined,
      timeFrom(time && time.padStart(5, "0")),
    );
    return (
      set && [
        set,
        ...(every && Number(every) > 0 && every.length < 4
          ? [
              setRepeat(
                repeatOf({
                  every: Number(every),
                  unit: unit as Unit,
                  fromDone: how === ".+",
                }),
              ),
            ]
          : []),
      ]
    );
  });
  take(PRIORITY, ([, letter]) => {
    if (attached.priority) return undefined;
    attached.priority = letter as "A";
    return { field: "priority", words: `Priority ${letter}` };
  });
  let first: string | undefined;
  take(EVERY, ({ groups }) => {
    if (attached.repeat) return undefined;
    const { other, unit } = groups!;
    const every = other ? (other.toLowerCase() === "other" ? 2 : +other) : 1;
    if (every < 1) return undefined;
    /* "Month" starts like Monday. */
    const weekday = /^(?:day|week|month|year)$/i.test(unit)
      ? -1
      : weekdayIn(unit);
    if (weekday >= 0) first = nextWeekday(today, weekday);
    return setRepeat(
      repeatOf({
        every,
        unit: weekday >= 0 ? "w" : (unit[0].toLowerCase() as Unit),
        fromDone: false,
      }),
    );
  });
  const dated = (field: "scheduled" | "deadline") => (match: RegExpExecArray) =>
    setDay(
      field,
      dayFrom(match.groups!.date, today),
      timeFrom(match.groups!.time),
    );
  take(BY, dated("deadline"));
  take(ON, dated("scheduled"));
  take(BARE, dated("scheduled"));
  /* It comes round again from some day: the one it says, or today. */
  if (attached.repeat && !attached.scheduled && !attached.deadline) {
    attached.scheduled = first ?? today;
    const repeats = parts.find(({ field }) => field === "repeat")!;
    repeats.words += `, from ${dayWords(attached.scheduled, today)}`;
  }
  const addTags = (tags: string[]) => {
    const own = tags.map(tagOf).filter(Boolean);
    attached.tags = [...new Set([...(attached.tags ?? []), ...own])];
    return own.map((tag) => ({ field: "tags" as const, words: `#${tag}` }));
  };
  take(ORG_TAGS, ([, tags]) => addTags(tags.split(":")));
  take(TAG, ([, tag]) => addTags([tag]));
  take(LENGTH, ({ groups }) => {
    const { name = "", hours = 0, rest = 0, minutes = 0 } = groups!;
    const length = Number(hours) * 60 + Number(rest) + Number(minutes);
    if (length < 1 || length > 24 * 60) return undefined;
    const timers = attached.timers ?? [];
    const title = name && name[0].toUpperCase() + name.slice(1);
    attached.timers = [
      ...timers,
      {
        id: timers.length === 0 ? "" : String(timers.length + 1),
        name: title,
        minutes: length,
      },
    ];
    const [h, m] = [Math.floor(length / 60), length % 60];
    const words = [h && `${h}h`, m && `${m}m`].filter(Boolean).join(" ");
    return { field: "timers", words: `${title || "Timer"} ${words}` };
  });

  const title = left
    .replace(/\0+/g, " ")
    .replace(/\s+([,.;!?])/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;]+|[\s,;]+$/g, "");
  /* Nothing but what is attached: then it is the words. */
  return title
    ? { title, attached, parts }
    : { title: line.replace(/\s+/g, " ").trim(), attached: {}, parts: [] };
}
