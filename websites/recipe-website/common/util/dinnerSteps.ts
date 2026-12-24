/**
 * A recipe's steps as the dinner clock lays them out (`dinnerClock.ts`): for
 * each step, how long the cook's hands are needed and how long it waits, in
 * the oven, on the stove or on its own.
 *
 * Every time comes from the step's own words (`findStepTimes`, the reader
 * behind the timer buttons), and a long wait (a chill, a marinade, a rise)
 * is `prepSteps.ts`'s, so the clock and the Make ahead list never disagree
 * about one. A wait that needs the day before is marked `ahead` by the layout,
 * from the same `daysBefore`.
 *
 * **A step that gives no time is never given an exact one.** It is counted
 * with a share of the recipe's own prep time, or five minutes where the
 * recipe states none, and carries `guess`: whatever is timed through it says
 * "about". Where the words can be read two ways the longer time is used,
 * since an early dish waits and a late one is not cooked.
 *
 * Pure. It runs on the server; the page gets the result.
 */
import type { InstructionEntry, Recipe } from "../controller/types";
import { sentences } from "./headsUp";
import { readOven, type PlanOven } from "./planTimes";
import { STORAGE_RE, TIP_RE, readPrepSteps, type PrepStep } from "./prepSteps";
import { readChoices } from "./readChoices";
import { shownPath } from "./alternatives";
import type { Picks } from "./alternatives";
import { stepNumbers } from "./stepNumbers";
import { findStepTimes, type StepTime } from "./timeText";
import { joinSplitNumbers } from "./writtenNumbers";

/** What a timed stretch is. `hands`: the cook can't leave it. */
export type PartKind = "hands" | "oven" | "stove" | "wait";

/** The oven's heat for a stretch in it; the grill inside it has no degrees. */
export type OvenHeat = PlanOven | "broil";

/** One timed stretch of a step, as its words say it. */
export interface ClockPart {
  kind: PartKind;
  /** Minutes: the low end, or the only time. */
  min: number;
  /** A range's high end, or a limit's: what the clock counts. */
  max?: number;
  /** Seconds for a timer, and the words on it; absent for a long wait. */
  timer?: { index: number; seconds: number; text: string };
  /** "about 20 minutes", "at least 2 hours". */
  about?: true;
  /** The minutes are for each pound: `cookTime` says how long in all. */
  byWeight?: true;
  /** The minutes are the recipe's cook time, since the steps give none. */
  fromRecipe?: true;
  /** The oven's heat; absent when the steps don't say it. */
  heat?: OvenHeat;
  /** A long wait, as the Make ahead list reads it. */
  prep?: PrepStep;
}

/** One step on the clock. */
export interface ClockStep {
  /** The recipe page's number. */
  step: number;
  /** What its timers are keyed by (`stepTimerId`), when not the number. */
  timerKey?: string;
  /** The step's words, without what `heat` says instead, cut to a line or two. */
  text: string;
  /** Minutes of work the step doesn't time, before and after its first time. */
  guess?: { before: number; after: number };
  parts: ClockPart[];
  /** "Meanwhile, …": it runs beside the step before it. */
  during?: true;
  /** "165°F": the step goes by a thermometer, not by its minutes. */
  until?: string;
}

/** A recipe on the clock. */
export interface ClockRecipe {
  steps: ClockStep[];
  /** Where the untimed steps' minutes come from. */
  guess?: "recipe" | "none";
  /** It says to heat the oven, which the clock places itself. */
  preheats?: true;
  /**
   * A step that cooks with no time given, in a recipe that states none either:
   * nothing can say when to start this dish.
   */
  unsure?: { step: number; why: "weight" | "time" };
  /** Minutes: the recipe's total, where its steps add up to far less. */
  says?: number;
}

/** What a step is counted as when nothing says how long it takes. */
export const NO_TIME_MINUTES = 5;
/** The most one untimed step takes, however long the recipe's prep time. */
const MOST_UNTIMED = 20;
/** Longer than this, nobody stands over it. */
const HANDS_MOST = 20;
const TEXT_MOST = 150;

// --- what a time is for --------------------------------------------------------

const VERB_RE = new RegExp(
  [
    String.raw`(?<oven>(?<!\bpre-?)\bbak(?:e[sd]?|ing(?!\s+(?:sheets?|pans?|dish(?:es)?|soda|powder|trays?|stones?|steel|paper|racks?|mats?)))\b|\broast(?:s|ed)?\b(?!\s+(?:rest|from|to|out)\b)|\bbroil(?:s|ed)?\b|(?<!\bdutch[- ])\boven\b(?![- ](?:mitts?|racks?|safe|proof|door|light)))`,
    String.raw`(?<wait>\b(?:rest(?:s|ing)?|sit(?:s|ting)?|stand(?:s|ing)?(?!\s+mixer)|cool(?:s|ing)?|chill(?:s|ing)?|refrigerat(?:e[sd]?|ing|or)|fridge|freez(?:e[sr]?|ing)|ris(?:e[sn]?|ing)|proof(?:s|ing)?|prove|soak(?:s|ing)?|marinat(?:e[sd]?|ing)|steep(?:s|ing)?|set(?:s)?|harden|dry|drain|bloom|ferment|come to room temperature)\b)`,
    String.raw`(?<stove>\b(?:simmer(?:s|ed|ing)?|brais(?:e[sd]?|ing)|boil(?:s|ed|ing)?|steam(?:s|ed|ing)?|poach(?:es|ed|ing)?|slow[- ]?cook(?:er|ed)?|pressure|on\s+(?:low|high)\s+for)\b)`,
    String.raw`(?<hands>\b(?:cook(?:s|ed|ing)?|saut[eé](?:s|ed|ing)?|fry|fries|frying|sear(?:s|ed|ing)?|brown(?:s|ed|ing)?|grill(?:s|ed|ing)?|stir(?:s|ring)?|whisk(?:s|ing)?|whip|beat|cream|knead(?:s|ing)?|mix|toast(?:s|ed|ing)?|shake|blend|process|toss|melt|heat|microwave|reduce|char|blanch|caramelize)\b)`,
  ].join("|"),
  "giu",
);

/** The kind of the verb nearest before `at`, else the first after it. */
function kindAt(sentence: string, from: number, at: number): PartKind {
  let before: PartKind | undefined;
  let after: PartKind | undefined;
  for (const match of sentence.matchAll(VERB_RE)) {
    const kind = (Object.keys(match.groups ?? {}) as PartKind[]).find(
      (name) => match.groups![name] !== undefined,
    )!;
    /* "Cook until the onions soften, 5 minutes": the cooking's, not theirs. */
    if (/\b(?:un)?till?\b[^,;]*$/i.test(sentence.slice(from, match.index))) {
      continue;
    }
    if (match.index < at) {
      /* "Remove from the oven and cool": out of it, not in it. */
      if (
        kind === "oven" &&
        /\b(?:from|out\s+of)\s+(?:the\s+)?$/i.test(
          sentence.slice(0, match.index),
        )
      ) {
        continue;
      }
      if (match.index >= from || before === undefined) before = kind;
    } else if (after === undefined) after = kind;
  }
  return before ?? after ?? "hands";
}

/** A time that limits or repeats rather than lasting. */
const NOT_A_WAIT_BEFORE =
  /\b(?:every|within|beyond|past|exceed(?:ing)?|(?:the\s+)?(?:last|final|first)|(?:no|not)\s+(?:more|longer)\s+than|halfway(?:\s+through)?|in\s+the\s+past)\s*(?:\w+\s+)?$/i;
const NOT_A_WAIT_AFTER =
  /^\s*(?:ahead|earlier|old\b|in\s+advance|if\b|for\s+(?:a|an|each|smaller|larger|mini|\d))/i;
const UP_TO_BEFORE = /\b(?:up\s+to|as\s+(?:long|much)\s+as)\s*$/i;
/** "12 to 15 minutes per pound": the length hangs on the weight. */
const BY_WEIGHT =
  /^\s*(?:\(?\s*)?(?:per|a|an|for\s+(?:each|every)|each|\/)\s*(?:lb|pound|kg|kilo|half[- ]pound|500\s*g)/i;
const BEFORE_AFTER = /^\s*(?:before|prior\s+to)\b/i;
/** "Take it out of the fridge 1 hour before cooking": a wait all the same. */
const BEFORE_COOKING =
  /^\s*(?:before|prior\s+to)\s+(?:you(?:[’']re)?\s+)?(?:(?:plan|want|ready|start)\s+(?:to\s+)?)?(?:cook|bak|roast|grill|sear|smok)/i;
const ABOUT_BEFORE =
  /\b(?:about|around|approximately|roughly|at\s+least|(?:a\s+)?minimum(?:\s+of)?|~|or\s+so)\s*$/i;
const ABOUT_AFTER =
  /^\s*(?:or\s+(?:so|until|longer|more)\b|,?\s*approximately)/i;
const EACH_SIDE =
  /^[^.;,]{0,12}\b(?:(?:per|a|each|every)\s+side|on\s+(?:each|both|either)\s+sides?)\b/i;
const TOTAL_NEAR = /^\s*(?:in\s+)?(?:total|altogether|all\s+together)\b/i;
const TOTAL_BEFORE =
  /\btotal(?:\s+(?:of|time|cook(?:ing)?\s+time))?\s*:?\s*(?:of\s+)?(?:about\s+)?$/i;
const MORE_NEAR =
  /\b(?:other|second|more|longer|another|additional|further|extra|remaining)\b/i;
const KEEP_WARM = /\b(?:keep|stay|hold)s?\s+(?:\w+\s+){0,3}(?:warm|hot)\b/i;

/** Only the words between two times that say the second follows the first. */
const THEN_RE = /;|\bthen\b|\bnext\b|\bfollowed\s+by\b/i;

/** "450F/230C", "400℉", "375°" as the plan's reader wants them: "450°F". A
 * number of 300 or more without a letter is only ever F. */
function plainDegrees(sentence: string): string {
  return sentence
    .replace(/℉/g, "°F")
    .replace(/℃/g, "°C")
    .replace(/\bpre-?heated\s+(?=\d{3})/gi, "")
    .replace(
      /\b(\d{3})\s*(?:°|º|˚)?\s*([FC])\s*\/\s*\d{3}\s*(?:°|º|˚)?\s*[FC]?\b/g,
      "$1°$2",
    )
    .replace(
      /\b([345]\d\d)\s*(?:°|º|˚|degrees?\b)(?!\s*(?:F|C|\d)\b|\s*(?:fahr|cels))/gi,
      "$1°F",
    );
}

/** Heat that isn't the oven's: the food's, the oil's, a plate's. */
const NOT_THE_OVEN_RE =
  /\b(?:internal|thermometer|reads?|registers?|reach\w*|oil|fry\w*|fries|warm|grill|smoker|inside)\b/i;

/**
 * The oven's heat, by the plan's own reader (`readOven`), else the one
 * temperature of a sentence that bakes, roasts or names the oven.
 */
function ovenOf(written: string): PlanOven | undefined {
  const sentence = plainDegrees(written);
  /* By clause: "Preheat the oven to 400°F and brush with oil" is no fryer. */
  for (const clause of sentence.split(/[,;]|\b(?:and|until|then)\b/i)) {
    const read = readOven(clause);
    if (read) return read;
  }
  if (NOT_THE_OVEN_RE.test(sentence)) return undefined;
  if (!/\b(?:oven|bak(?:e|ing)|roast(?:ing)?)\b/i.test(sentence))
    return undefined;
  const match = /\b(\d{3})\s*(?:°|º|˚|degrees?)?\s*([FC])\b/.exec(sentence);
  if (!match) return undefined;
  const degrees = Number(match[1]);
  const unit = match[2] as "F" | "C";
  const [low, high] = unit === "F" ? [200, 550] : [90, 290];
  return degrees < low || degrees > high ? undefined : { degrees, unit };
}

function heatOf(sentence: string, before: string): OvenHeat | undefined {
  if (/\bbroil/i.test(before)) return "broil";
  return ovenOf(sentence);
}

/** "Reduce the oven to 325°F", "lower the temperature to 160°C". */
const TURN_RE =
  /\b(?:reduc|lower|turn|increas|rais|drop)\w*\b[^.;]{0,45}?\bto\s+(\d{3})\s*(?:°|º|˚|degrees?)\s*(F|C)?\b/i;

function turned(sentence: string): PlanOven | undefined {
  const match = TURN_RE.exec(plainDegrees(sentence));
  if (!match || /\b(?:oil|internal|thermometer)\b/i.test(sentence)) {
    return undefined;
  }
  const degrees = Number(match[1]);
  const unit = match[2]?.toUpperCase() ?? (degrees >= 300 ? "F" : undefined);
  return unit ? { degrees, unit: unit as "F" | "C" } : undefined;
}

/** A sentence that only heats the oven: the clock says when, not the step. */
const PREHEAT_RE =
  /^(?:(?:meanwhile|first),?\s+)?(?:pre-?\s?heat|heat|set|turn\s+on)\s+(?:(?:the|your|an?)\s+)?oven\s+(?:to|at)\s+[\d\s°º˚FCfc()/,.–-]*(?:degrees?|fahrenheit|celsius|gas|mark|fan|convection|or|and|[\d\s°º˚FCfc()/,.–-])*[.!]?$/i;

/** "Serve warm.", "Enjoy!": the meal itself. */
const SERVE_RE =
  /^(?:serve|enjoy|dig\s+in|bon\s+app[eé]tit|makes?\s+\d|yields?\b|see\b|note\b|\*)/i;

/** A step about keeping it, making it ahead or the page itself. */
const ASIDE_RE =
  /^(?:storage|(?:to\s+)?(?:store|reheat|freeze)\b(?!.*\b(?:then|until\s+firm)\b)|(?:cover\s+|store\s+)?(?:any\s+)?left\s?overs?\b|make[- ]ahead|to\s+make\s+ahead|freezing|did\s+you|notes?:|variations?:|tips?:)|\b(?:stays?|keeps?|keep)\s+(?:fresh|well|in\s+(?:the|an)|for\s+(?:up|\d))|\bcan\s+be\s+(?:stored|frozen|refrigerated)\b/i;

/**
 * Food that cooks until it is done, with no time said: "Roast at 325°F until
 * a thermometer reads 165°F", "simmer until tender".
 */
const UNTIMED_COOK_RE =
  /(?<!\bpre-?)\b(?:bak(?:e|ing)|roast(?:ing)?|brais(?:e|ing)|smok(?:e|ing)|simmer(?:ing)?|slow\s+cook)\b(?!\s+(?:sheet|pan|dish|powder|soda|tray))[^.;]*?\b(?:un)?til\b[^.;]*?(?:\b(?:done|tender|cooked|golden|brown(?:ed)?|set|baked|soft|crisp\w*|temperature|thermometer|reads?|registers?|internal|clean|reaches)\b|\d\s*(?:°|degrees))/i;

/** "until a thermometer in the thickest part reads 165°F". */
const INSIDE_RE =
  /\b(?:internal\s+temp\w*|thickest|meat\s+thermometer|instant[- ]read|probe|inside\s+(?:temp\w*|reads|registers))\b/i;
const DEGREES_RE = /(\d{2,3})\s*(?:°|º|˚|degrees?)\s*(F|C)\b/gi;

function untilOf(sentence: string): string | undefined {
  const inside = INSIDE_RE.exec(sentence);
  if (!inside) return undefined;
  const all = [...sentence.matchAll(DEGREES_RE)].filter(
    ([, degrees, unit]) =>
      Number(degrees) < (unit.toUpperCase() === "F" ? 215 : 101),
  );
  const near = all.sort(
    (a, b) =>
      Math.abs(a.index - inside.index) - Math.abs(b.index - inside.index),
  )[0];
  return near && `${near[1]}°${near[2].toUpperCase()}`;
}

/** The few entities a stored step may hold, as the page's Markdown shows them. */
const plain = (text: string) =>
  text
    .replace(/&#0?39;|&rsquo;|&lsquo;/g, "’")
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/&deg;/g, "°")
    .replace(/&frac12;/g, "½");

const words = (text: string) => text.match(/[\p{L}\d/½¼¾]+/gu)?.length ?? 0;

// --- one sentence ----------------------------------------------------------------

interface Timed {
  parts: ClockPart[];
  /** Words of work before the first time that isn't its own. */
  lead: number;
}

/** "Bake 5 more minutes" as the time reader wants it: "5 minutes more". */
function plainTimes(sentence: string): string {
  return sentence.replace(
    /([\d½¼¾⅓⅔])\s+(more|additional|further|full|extra|whole)\s+(minutes?|mins?|hours?|hrs?)\b/gi,
    "$1 $3 $2",
  );
}

const ceilMinutes = (seconds: number) => Math.max(1, Math.ceil(seconds / 60));

/** A sentence's times, in order: none for one that times nothing. */
function readTimes(
  written: string,
  heat: OvenHeat | undefined,
  soFar: readonly ClockPart[],
  index: () => number,
): Timed {
  const sentence = plainTimes(written);
  /* The page's timer buttons number the times they find; one only read here
   * has a number of its own. */
  const buttons = findStepTimes(written).map(({ text }) => text);
  const all = findStepTimes(sentence).map((time, i) => {
    const button = buttons.indexOf(time.text);
    if (button >= 0) buttons.splice(button, 1);
    return { time, at: button >= 0 ? index() : 90 + i };
  });
  const none = { parts: [], lead: words(sentence) };
  if (all.length === 0) return none;
  if (
    STORAGE_RE.test(sentence) ||
    TIP_RE.test(sentence) ||
    KEEP_WARM.test(sentence)
  ) {
    return { parts: [], lead: 0 };
  }
  const parts: Array<ClockPart & { time: StepTime; seconds: number }> = [];
  for (const { time, at } of all) {
    const before = sentence.slice(0, time.start);
    const after = sentence.slice(time.end);
    if (NOT_A_WAIT_BEFORE.test(before) || NOT_A_WAIT_AFTER.test(after)) {
      continue;
    }
    const previous = parts.at(-1);
    const between = previous && sentence.slice(previous.time.end, time.start);
    const kind = kindAt(sentence, previous?.time.end ?? 0, time.start);
    /* "Rest 30 minutes before carving" is a wait; "15 minutes before the ham
     * is done, …" is a moment inside another. */
    if (
      BEFORE_AFTER.test(after) &&
      !BEFORE_COOKING.test(after) &&
      !/\b(?:rest|sit|stand|cool|let|allow|set|chill|refrigerate)\b/i.test(
        before,
      )
    ) {
      continue;
    }
    /* "Rise 1 hour, or 30 minutes somewhere warm": one or the other. */
    const either =
      previous !== undefined &&
      /\bor\s+(?:\w+\s+){0,3}$/i.test(between!) &&
      !MORE_NEAR.test(between!);
    if (UP_TO_BEFORE.test(before) && (previous || kind === "wait")) {
      /* "20 minutes, up to 30": the longer end of the same time. How long
       * something may sit is not how long it has to. */
      if (previous && previous.kind !== "wait") {
        previous.max = Math.max(previous.max ?? 0, ceilMinutes(time.seconds));
      }
      continue;
    }
    /* "After 20 minutes, turn it": inside a wait that was already counted. */
    if (/\bafter\s+(?:about\s+)?$/i.test(before)) {
      const counted = [...soFar, ...parts].some(
        (part) => (part.max ?? part.min) * 60 >= time.seconds,
      );
      if (counted) continue;
    }
    const sides = EACH_SIDE.test(after) ? 2 : 1;
    const top = (time.maxSeconds ?? time.seconds) * sides;
    const own =
      heatOf(sentence, sentence.slice(previous?.time.end ?? 0, time.start)) ??
      heat;
    const byWeight = BY_WEIGHT.test(after);
    const part = {
      kind: BEFORE_COOKING.test(after)
        ? "wait"
        : kind === "hands" && (byWeight || top > HANDS_MOST * 60)
          ? "stove"
          : kind,
      min: ceilMinutes(time.seconds * sides),
      ...(time.maxSeconds !== undefined ? { max: ceilMinutes(top) } : {}),
      ...(byWeight
        ? { byWeight: true as const }
        : { timer: { index: at, seconds: time.seconds, text: time.text } }),
      ...(ABOUT_BEFORE.test(before) || ABOUT_AFTER.test(after)
        ? { about: true as const }
        : {}),
      ...(kind === "oven" && own ? { heat: own } : {}),
      time,
      seconds: top,
    } satisfies ClockPart & { time: StepTime; seconds: number };
    if (TOTAL_NEAR.test(after) || TOTAL_BEFORE.test(before)) {
      /* "…, 40 minutes total": what the ones before it add up to. */
      const sum = parts.reduce((all, each) => all + each.seconds, 0);
      if (sum >= top) continue;
      parts.splice(0, parts.length, part);
      continue;
    }
    if (previous) {
      VERB_RE.lastIndex = 0;
      const follows =
        THEN_RE.test(between!) ||
        VERB_RE.test(between!) ||
        MORE_NEAR.test(between!) ||
        /^\s*(?:more|longer)\b/i.test(after);
      VERB_RE.lastIndex = 0;
      if (either || !follows) {
        /* Two ways of saying one wait: the longer. */
        if (part.seconds > previous.seconds) parts.splice(-1, 1, part);
        continue;
      }
    }
    parts.push(part);
  }
  if (parts.length === 0) return { parts: [], lead: words(sentence) };
  const lead = words(sentence.slice(0, parts[0].time.start));
  return {
    parts: parts.map(({ time: _time, seconds: _seconds, ...part }) => {
      void _time;
      void _seconds;
      return part;
    }),
    /* "Cover the potatoes with water and boil for" is the boil's; more than
     * a phrase before it is work of its own. */
    lead: Math.max(0, lead - 10),
  };
}

// --- the recipe --------------------------------------------------------------------

function cut(text: string): string {
  if (text.length <= TEXT_MOST) return text;
  const short = text.slice(0, TEXT_MOST);
  return `${short.slice(0, Math.max(short.lastIndexOf(" "), 80)).replace(/[\s,;:.–-]+$/, "")}…`;
}

interface Draft {
  step: ClockStep;
  /** It cooks "until done" and gives no time for it. */
  untimed?: { kind: PartKind; heat?: OvenHeat };
  before: number;
  after: number;
}

/** The recipe on its path (`recipeOnPath`), with each step's timer keys. */
export function readClockSteps(
  recipe: Pick<Recipe, "instructions" | "prepTime" | "cookTime" | "totalTime">,
  timerKeys?: ReadonlyMap<number, number | string>,
): ClockRecipe {
  const numbers = stepNumbers(recipe.instructions);
  const drafts: Draft[] = [];
  let heat: OvenHeat | undefined;
  let preheats = false;
  const all = (recipe.instructions ?? []).flatMap(
    (entry: InstructionEntry, i) =>
      ("instructions" in entry ? (entry.instructions ?? []) : [entry]).map(
        (step, j) => ({ text: step.text ?? "", number: numbers[i][j] }),
      ),
  );
  for (const { text, number } of all) {
    const parts: ClockPart[] = [];
    const kept: string[] = [];
    let before = 0;
    let after = 0;
    let until: string | undefined;
    let count = 0;
    const index = () => count++;
    const whole = sentences(plain(joinSplitNumbers(text)));
    if (whole.length === 0 || ASIDE_RE.test(whole[0])) continue;
    let untimed: Draft["untimed"];
    const work = (n: number) => {
      if (parts.length === 0) before += n;
      else after += n;
    };
    for (const sentence of whole) {
      const oven = ovenOf(sentence) ?? turned(sentence);
      if (PREHEAT_RE.test(sentence) && oven) {
        heat = oven;
        preheats = true;
        findStepTimes(sentence).forEach(index);
        continue;
      }
      kept.push(sentence);
      if (oven) heat = oven;
      until = untilOf(sentence) ?? until;
      /* The Make ahead list's own reader first: one wait, read once. */
      const [long] = readPrepSteps({
        instructions: [{ text: sentence }],
      });
      if (long) {
        findStepTimes(sentence).forEach(index);
        /* "Overnight" alone: `daysBefore` puts it on the day before. */
        const min = long.min ?? 8 * 60;
        parts.push({
          kind: "wait",
          min,
          ...(long.atLeast ? { about: true as const } : {}),
          prep: { ...long, step: number },
        });
        continue;
      }
      const found = readTimes(sentence, heat, parts, index);
      if (found.parts.length === 0) {
        const cooks = UNTIMED_COOK_RE.exec(sentence);
        if (cooks) {
          const kind = kindAt(sentence, 0, cooks.index + 1);
          untimed = {
            kind: kind === "stove" ? "stove" : "oven",
            ...(kind !== "stove" && heat ? { heat } : {}),
          };
        }
        if (!SERVE_RE.test(sentence)) work(found.lead);
        continue;
      }
      work(found.lead);
      parts.push(...found.parts);
    }
    if (kept.length === 0) continue;
    /* A last "Serve warm." is the meal, not a step before it. */
    if (parts.length === 0 && kept.every((one) => SERVE_RE.test(one))) continue;
    const timerKey = timerKeys?.get(number);
    drafts.push({
      before,
      after,
      ...(untimed && !parts.some(({ kind }) => kind === untimed!.kind)
        ? { untimed }
        : {}),
      step: {
        step: number,
        ...(typeof timerKey === "string" ? { timerKey } : {}),
        text: cut(kept.join(" ")),
        parts,
        ...(/^(?:meanwhile|in\s+the\s+meantime|while\s+(?:the|it|they|your)\b)/i.test(
          kept[0],
        ) && drafts.length > 0
          ? { during: true as const }
          : {}),
        ...(until ? { until } : {}),
      },
    });
  }
  const unsure = fillCooking(recipe, drafts);
  const guess = shareWork(recipe, drafts);
  const total =
    recipe.totalTime || (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0);
  const sum =
    timed(drafts) +
    drafts.reduce(
      (all, { step }) =>
        all + (step.guess ? step.guess.before + step.guess.after : 0),
      0,
    );
  return {
    steps: drafts.map(({ step }) => step),
    ...(guess ? { guess } : {}),
    ...(preheats ? { preheats: true as const } : {}),
    ...(unsure ? { unsure } : {}),
    ...(total - sum > 15 && sum < total * 0.75 ? { says: total } : {}),
  };
}

type Times = Pick<Recipe, "prepTime" | "cookTime" | "totalTime">;

const COOKING: PartKind[] = ["oven", "stove", "hands"];

function timed(drafts: readonly Draft[], kinds?: readonly PartKind[]): number {
  return drafts
    .flatMap(({ step }) => step.parts)
    .filter(
      ({ kind, byWeight }) => !byWeight && (!kinds || kinds.includes(kind)),
    )
    .reduce((all, { min, max }) => all + (max ?? min), 0);
}

/**
 * Cooking the steps don't time, from the recipe's cook time (or its total):
 * "bake until golden", "15 minutes per pound", and steps whose times fall well
 * short of what the recipe says. Counting those as a few minutes would put a
 * roast in an hour before dinner. Answers the step that nothing gives a time
 * for: that dish can't be put on a clock.
 */
function fillCooking(
  { cookTime = 0, prepTime = 0, totalTime = 0 }: Times,
  drafts: Draft[],
): ClockRecipe["unsure"] {
  const cooking = cookTime || (totalTime > prepTime ? totalTime - prepTime : 0);
  const left = cooking - timed(drafts, COOKING);
  const open = drafts.filter(
    ({ untimed, step }) =>
      untimed || step.parts.some(({ byWeight }) => byWeight),
  );
  if (open.length > 0) {
    if (left < 5) {
      const { step } = open[0];
      return {
        step: step.step,
        why: step.parts.some(({ byWeight }) => byWeight) ? "weight" : "time",
      };
    }
    /* The whole of it to the last, the one the dish is waited for by. */
    open.forEach(({ step, untimed }, index) => {
      const minutes = index === open.length - 1 ? left : 0;
      const at = step.parts.findIndex(({ byWeight }) => byWeight);
      const had = step.parts[at];
      const part: ClockPart = {
        kind: had?.kind ?? untimed!.kind,
        min: Math.max(minutes, 1),
        about: true,
        fromRecipe: true,
        ...((had?.heat ?? untimed?.heat)
          ? { heat: had?.heat ?? untimed?.heat }
          : {}),
      };
      step.parts = step.parts.filter(({ byWeight }) => !byWeight);
      step.parts.splice(Math.max(at, 0), 0, part);
    });
    return undefined;
  }
  /* Steps that time some of it: the rest goes to the longest stretch. */
  if (left > 15 && left > cooking / 4) {
    const longest = drafts
      .flatMap(({ step }) => step.parts)
      .filter(({ kind }) => kind === "oven" || kind === "stove")
      .reduce<ClockPart | undefined>(
        (most, part) =>
          !most || (part.max ?? part.min) >= (most.max ?? most.min)
            ? part
            : most,
        undefined,
      );
    if (longest) {
      longest.max = (longest.max ?? longest.min) + left;
      longest.about = true;
      longest.fromRecipe = true;
    }
  }
  return undefined;
}

/**
 * The untimed work's minutes, shared by how much each step says: what the
 * prep time or the total leaves once every time in the steps is taken off,
 * whichever is more.
 */
function shareWork(
  { prepTime = 0, totalTime = 0 }: Times,
  drafts: Draft[],
): ClockRecipe["guess"] {
  const loose = drafts.filter(({ before, after }) => before + after > 0);
  if (loose.length === 0) return undefined;
  const hands = timed(drafts, ["hands"]);
  const waits = timed(drafts, ["wait"]);
  /* A prep time long enough for the rise has the rise in it. */
  const work = prepTime - hands - (prepTime >= hands + waits ? waits : 0);
  const budget = Math.max(work, totalTime - timed(drafts));
  /* Under a minute a step, the number says nothing about the steps. */
  const known = budget >= loose.length;
  const all = loose.reduce((n, { before, after }) => n + before + after, 0);
  for (const draft of loose) {
    const own = draft.before + draft.after;
    const minutes = known
      ? Math.min(MOST_UNTIMED, Math.max(1, Math.round((budget * own) / all)))
      : NO_TIME_MINUTES;
    const before = Math.round((minutes * draft.before) / own);
    draft.step.guess = { before, after: minutes - before };
  }
  return known ? "recipe" : "none";
}

/** A stored recipe's timer keys on the path `picks` choose, by step number. */
export function clockTimerKeys(
  stored: Pick<Recipe, "instructions" | "ingredients">,
  picks?: Picks,
): Map<number, number | string> | undefined {
  const choices = readChoices(stored);
  if (choices.sets.length === 0) return undefined;
  const single: Picks = {};
  for (const set of choices.sets) {
    const pick = picks?.[set.key];
    single[set.key] = set.options.some(({ slug }) => slug === pick)
      ? pick!
      : set.options[0].slug;
  }
  return new Map(
    shownPath(choices, single)
      .steps.flat()
      .filter(({ shown }) => shown)
      .map(({ number, timerKey }) => [number, timerKey]),
  );
}
