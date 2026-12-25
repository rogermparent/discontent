/**
 * Where in a recipe's video each step is shown: a guess, from the video's
 * chapters and what is said in it, by words alone. No model.
 *
 * A step and a stretch of the video are alike by the words they share, a rare
 * word counting for more than one said all the way through. The steps are
 * then laid along the video **in order**, each at or after the one before, so
 * that the whole recipe fits best: the butter in step 1 is the first butter,
 * not the last. A chapter whose title names a step pulls that step to it.
 *
 * **A step that fits nowhere well gets no time.** Better a step without "Show
 * me" than one that plays the wrong minute. Every time is a guess for a person
 * to set right, and says what it rests on (`from`, `words`).
 *
 * A time somebody wrote into a step by hand (`<VideoTime time={90}>`) is kept
 * as it is, and the steps around it are laid out around it.
 *
 * Pure; `editor/controller/videoCaptions.ts` fetches what this reads.
 */
import type { InstructionEntry } from "../controller/types";
import type { CaptionCue } from "./captions";
import { stepNumbers } from "./stepNumbers";
import { stepPlainText } from "./stepPlainText";

export interface VideoChapter {
  title: string;
  /** Seconds. */
  start: number;
}

export interface VideoWords {
  chapters: readonly VideoChapter[];
  cues: readonly CaptionCue[];
  /** Seconds; 0 when nothing says. */
  duration?: number;
  /** Where the recipe starts, in a video of several (`videoStartSeconds`). */
  from?: number;
}

export interface StepVideoTime {
  /** The step's place in the stored recipe. */
  entry: number;
  step: number;
  /** Its number on the recipe page. */
  number: number;
  /** Seconds, or nothing where no part of the video fits. */
  at?: number;
  /** What the time rests on; `written`: somebody set it by hand. */
  from?: "written" | "chapter" | "captions";
  /** The words the step and that part of the video share, the rarest first. */
  words: string[];
}

// --- words --------------------------------------------------------------------

/** Words that say nothing about which step this is. */
const STOP = new Set(
  (
    "a about after again all also an and any are as at back be because been before but by can come could did do does " +
    "down each few first for from get go going good got had has have here how i if in into is it its just kind know " +
    "last let like little look looking make making me minute minutes more my need next not now of off ok okay on once " +
    "one or other our out over people place put really right same see set should side so some start step still sure take " +
    "than that the their them then there these they thing things this time to together too two until up use using very " +
    "want was way we well were what when where which while who will with would you your hour hours second seconds " +
    "about around half another both even gonna wanna lot bit"
  ).split(" "),
);

/** One form for "kneading", "kneads" and "knead"; "tomatoes" and "tomato". */
export function wordStem(word: string): string {
  let stem = word;
  if (stem.length > 4 && /(?:ches|shes|sses|xes|zes|oes)$/.test(stem)) {
    stem = stem.slice(0, -2);
  } else if (stem.length > 4 && stem.endsWith("ies")) {
    stem = `${stem.slice(0, -3)}y`;
  } else if (stem.length > 3 && /[^su]s$/.test(stem)) {
    stem = stem.slice(0, -1);
  }
  const cut = /^(.{3,}?)(?:ing|ed)$/.exec(stem);
  if (cut && /[aeiouy]/.test(cut[1])) {
    /* "chopping" → "chop", but "rolling" → "roll", "pressed" → "press". */
    stem = cut[1].replace(/([^aeioulszf])\1$/, "$1");
  }
  return stem.length > 3 ? stem.replace(/e$/, "") : stem;
}

/** A text's telling words, each once. */
function telling(text: string): Set<string> {
  const out = new Set<string>();
  const words = text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .match(/[a-z]{3,}/g);
  for (const word of words ?? []) {
    if (!STOP.has(word)) out.add(wordStem(word));
  }
  return out;
}

// --- the video, in stretches -----------------------------------------------------

/** How much of the video a step is held against, and how finely, in seconds. */
const STRETCH = 45;
const STRIDE = 8;

interface Stretch {
  start: number;
  words: Set<string>;
  chapter: number;
}

function stretches({ chapters, cues, from = 0 }: VideoWords): Stretch[] {
  const said = cues
    .filter(({ start }) => start >= from)
    .map(({ start, text }) => ({ start, words: telling(text) }));
  const chapterAt = (at: number) =>
    chapters.reduce((found, { start }, i) => (start <= at ? i : found), -1);
  const starts = new Set<number>();
  /* Every chapter's start, and a cue's start every few seconds. */
  chapters.forEach(({ start }) => {
    if (start >= from) starts.add(start);
  });
  let last = -Infinity;
  for (const { start } of said) {
    if (start - last < STRIDE) continue;
    starts.add(start);
    last = start;
  }
  return [...starts]
    .sort((a, b) => a - b)
    .map((start) => {
      const words = new Set<string>();
      for (const cue of said) {
        if (cue.start < start || cue.start >= start + STRETCH) continue;
        cue.words.forEach((word) => words.add(word));
      }
      return { start, words, chapter: chapterAt(start) };
    });
}

// --- fitting ----------------------------------------------------------------------

/** The least a step must fit to be given a time. */
const LEAST = 0.9;
/** The words it must share with what is said, unless a chapter names it. */
const LEAST_WORDS = 2;

const TIME_TAG_RE = /<VideoTime\s+time=[{"']*(\d+(?:\.\d+)?)/;

interface Fit {
  score: number;
  chapter: boolean;
  words: string[];
}

/** How well a chapter's title names a step: the share of its words. */
function named(title: Set<string>, step: Set<string>): number {
  if (title.size === 0) return 0;
  const shared = [...title].filter((word) => step.has(word)).length;
  const share = shared / title.size;
  return share >= 0.5 ? share : 0;
}

/** Each step's place in the video, in the recipe's order. */
export function stepVideoTimes(
  instructions: readonly InstructionEntry[] = [],
  video: VideoWords,
): StepVideoTime[] {
  const numbers = stepNumbers(instructions);
  const steps = instructions.flatMap((entry, i) => {
    const inside =
      "instructions" in entry ? (entry.instructions ?? []) : [entry];
    const group = "instructions" in entry ? entry.name : "";
    return inside.map(({ name, text }, j) => {
      const written = TIME_TAG_RE.exec(text ?? "");
      return {
        entry: i,
        step: j,
        number: numbers[i][j],
        words: telling(
          [j === 0 ? group : "", name, stepPlainText(text)]
            .filter(Boolean)
            .join(" "),
        ),
        ...(written ? { written: Number(written[1]) } : {}),
      };
    });
  });
  const parts = stretches(video);
  const titles = video.chapters.map(({ title }) => telling(title));
  /* A word's weight: how few stretches say it. */
  const heard = new Map<string, number>();
  for (const { words } of parts) {
    for (const word of words) heard.set(word, (heard.get(word) ?? 0) + 1);
  }
  const weight = (word: string) =>
    Math.log(1 + parts.length / (heard.get(word) ?? parts.length));

  const fits: (Fit | undefined)[][] = steps.map((step, i) =>
    parts.map(({ start, words, chapter }) => {
      if ("written" in step) return undefined;
      const shared = [...step.words]
        .filter((word) => words.has(word))
        .sort((a, b) => weight(b) - weight(a));
      const byChapter = chapter < 0 ? 0 : named(titles[chapter], step.words);
      if (byChapter === 0 && shared.length < LEAST_WORDS) return undefined;
      /* A long step shares more words by being long. */
      const said =
        shared.reduce((sum, word) => sum + weight(word), 0) /
        Math.sqrt(Math.max(4, step.words.size));
      const score = said + byChapter * 1.5;
      if (score < LEAST) return undefined;
      /* Two places alike: the one nearer where the step falls in the recipe. */
      const length = video.duration || parts.at(-1)!.start || 1;
      const off = Math.abs(start / length - (i + 0.5) / steps.length);
      return {
        score: score + 0.25 * (1 - off),
        chapter: byChapter > 0,
        words:
          shared.length > 0
            ? shared
            : [...titles[chapter]].filter((word) => step.words.has(word)),
      };
    }),
  );

  /* Lay the steps along the video: best[i][p] is the best total with steps
   * up to i placed at or before stretch p. A step may go without a place. */
  const count = parts.length;
  const best = steps.map(() => new Array<number>(count + 1).fill(0));
  const chosen = steps.map(() => new Array<number>(count + 1).fill(-1));
  /* A hand-set time closes what is before it to later steps, and the rest to
   * earlier ones. */
  const bounds = steps.map((_, i) => ({
    low: Math.max(0, ...steps.slice(0, i).map((step) => step.written ?? 0)),
    high: Math.min(
      Infinity,
      ...steps.slice(i + 1).map((step) => step.written ?? Infinity),
    ),
  }));
  steps.forEach((_, i) => {
    for (let p = 0; p <= count; p += 1) {
      const above = i > 0 ? best[i - 1][p] : 0;
      /* Not placed; else placed at p - 1, or wherever it did best before. */
      best[i][p] = above;
      chosen[i][p] = -1;
      if (p === 0) continue;
      if (best[i][p - 1] > best[i][p]) {
        best[i][p] = best[i][p - 1];
        chosen[i][p] = chosen[i][p - 1];
      }
      const fit = fits[i][p - 1];
      const { start } = parts[p - 1];
      if (!fit || start < bounds[i].low || start > bounds[i].high) continue;
      if (above + fit.score > best[i][p]) {
        best[i][p] = above + fit.score;
        chosen[i][p] = p - 1;
      }
    }
  });
  const places = new Array<number>(steps.length).fill(-1);
  for (let i = steps.length - 1, p = count; i >= 0; i -= 1) {
    const at = chosen[i][p];
    places[i] = at;
    if (at >= 0) p = at + 1;
  }

  let before = video.from ?? 0;
  let chapterBefore = -1;
  return steps.map((step, i) => {
    const { entry, step: at, number } = step;
    const place = { entry, step: at, number };
    if (step.written !== undefined) {
      before = Math.max(before, step.written);
      return { ...place, at: step.written, from: "written", words: [] };
    }
    if (places[i] < 0) return { ...place, words: [] };
    const part = parts[places[i]];
    const fit = fits[i][places[i]]!;
    /* The first step of the chapter that names it starts with the chapter;
     * any other, with the first of its words said there. */
    const opens = fit.chapter && part.chapter !== chapterBefore;
    chapterBefore = part.chapter;
    const heardAt = video.cues.find(
      ({ start, text }) =>
        start >= part.start &&
        start < part.start + STRETCH &&
        [...telling(text)].some((word) => fit.words.includes(word)),
    )?.start;
    const found = opens
      ? video.chapters[part.chapter].start
      : (heardAt ?? part.start);
    const start = Math.floor(Math.max(before, found));
    before = start;
    return {
      ...place,
      at: start,
      from: fit.chapter ? "chapter" : "captions",
      words: fit.words.slice(0, 5),
    };
  });
}

/** Seconds as a video shows them: "4:12", "1:02:09". */
export function videoClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  return hours > 0
    ? `${hours}:${two(minutes)}:${two(whole % 60)}`
    : `${minutes}:${two(whole % 60)}`;
}
