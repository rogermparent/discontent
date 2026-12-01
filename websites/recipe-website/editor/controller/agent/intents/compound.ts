/**
 * A compound ask, split and held (56b, Roger's 55 c06: "Split and hold
 * both"). "Take the turkey off the Thanksgiving plan and give me a plan for
 * 8" is two asks. 55c's Dc2-2 held nothing for it; now:
 *
 * 1. **The split, in code** (D3, no model call: `splitAsk`). Only an ask
 *    that starts by taking a dish off a plan (`removalAsk` with a `rest`),
 *    or by replacing a plan whose new list goes on with a clause of its
 *    own (56c's `replaceAsk`: "… and take the turkey off my Thanksgiving
 *    plan", never "but drop the cookies"), is split (`leadOf`), so every
 *    other ask runs as before. The rest is read part by part: another
 *    removal ("… and take the ham off the Christmas plan") or replace,
 *    or a clause that leads with an ask's own word ("give", "put", "I
 *    bought" …: `ASK_LEAD`) and that the rules place in an intent run as a
 *    plan (`guessIntent`, `PLANNED_INTENTS`). An "and" that leads with no
 *    such word is no new part: a dish list ("the turkey and the stuffing")
 *    is the removal's own (56a), "my soup and salad plan" is a plan's name
 *    (Dc2-2), and "a plan with the ham and the rolls" stays one plan.
 * 2. **Unsure is 55c's answer.** A part the rules can't place, one that
 *    points back at another ("put it on the shopping list"), a removal they
 *    can't read, or more than `PARTS_MAX` parts: the whole ask holds
 *    nothing and the answer names what it couldn't read (`runPlanRemove`,
 *    or `runPlanReplace` for a replace, with `rest` and `unread`).
 * 3. **Context carried** (`runCompound`). A later part that makes a new
 *    plan and names no occasion takes the one an earlier part named (the
 *    plan's holiday by its words, else the plan's holiday tag): "a plan for
 *    8" after "the Thanksgiving plan" is a Thanksgiving plan for 8. And it
 *    leaves out what an earlier part takes off: the rows held to come off,
 *    and any recipe whose name has every word the ask used for the dish,
 *    so "the turkey" isn't put back on the new plan by another turkey.
 *    The answer says what was carried.
 * 4. **Each part through its own intent, in one job** (`IntentRun.asPart`):
 *    its writes held, its calls its own, the curator's own approval off
 *    (D2). The answer lists the parts, then each part's own answer under
 *    its number; the outcome (`PartsOutcome`) is one entry per part, each
 *    its own card (`ResultCards`), saved or skipped by itself.
 */
import { nameWords } from "recipe-website-common/util/closeRecipeName";
import { getGroup } from "../../curation/groups";
import { holidayList, type HolidayListRow } from "../../curation/holidays";
import { guessIntent, PLANNED_INTENTS } from "./guess";
import type { ChangesOutcome } from "./lists";
import type { MineOutcome } from "./mine";
import type { OnlineOutcome } from "./online";
import {
  holidayIn,
  type LeaveOut,
  type PlanCarried,
  type PlanOutcome,
} from "./plan";
import {
  CLAUSE,
  CLAUSE_LEAD,
  dishList,
  looksLikeRemoval,
  removalAsk,
  removalWords,
  type PlanRow,
  type RemovalAsk,
} from "./planRemove";
import { replaceAsk, type ReplaceAsk } from "./planReplace";
import type { IntentRun } from "./runner";

/** The intents a part may take: those a plan in code runs. */
export type PartIntent =
  "online" | "mine" | "plan" | "homepage" | "pantry" | "shopping";

/** The most parts one ask is split into; more is said, never run. */
export const PARTS_MAX = 4;

/** One part of a compound ask, as read. */
export interface AskPart {
  /** Its words, as asked: "give me a plan for 8" (its "and" gone). */
  text: string;
  intent: PartIntent;
  /** A removal part's dish and plan (55c's reading, with no rest). */
  removal?: RemovalAsk;
  /** A replace part's plan and new list (56c's reading, with no rest). */
  replace?: ReplaceAsk;
}

/**
 * How an ask splits: into two or more parts, or `unsure` — the ask goes on
 * past a removal (`rest`), and `unread` is the part the rules couldn't read
 * as an ask of its own.
 */
export type AskSplit =
  | { parts: AskPart[] }
  | {
      unsure: {
        /** What the ask starts with: a removal (55c) or a replace (56c). */
        lead: "removal" | "replace";
        rest: string;
        unread: string;
      };
    };

/**
 * The words a part may lead with: an ask's own ("give me", "put", "I
 * bought", "what can I make"), after "please", "can you" and the like. A
 * clause that leads with none of them ("and the stuffing", "and the rolls")
 * is the part before's.
 */
const ASK_LEAD =
  /^(?:(?:please|pls|ok|okay|so|now|also|then|can you|could you|would you|will you|i want to|i'?d like to)[\s,]+)*(?:take|remove|drop|delete|cut|scrap|nix|get rid of|give|make|plan|build|put|add|feature|unfeature|tick|check|cross|mark|find|search|show|tell|list|import|tag|replace|swap|redo|start|buy|let'?s|lets|i|we|what|which)\b/i;

/**
 * Words that point back at another part ("put it on the shopping list",
 * "make the new plan for 8"): such a part can't run on its own.
 */
const BACK =
  /\b(?:it|them|those|these|that one|this one|the same|the new (?:plan|one|list|menu))\b/i;

const isPartIntent = (id: string): id is PartIntent =>
  PLANNED_INTENTS.has(id as PartIntent);

/**
 * The ask's words as `removalAsk` reads them (plain, its closing "please"
 * and punctuation gone), in the ask's own case where that lines up.
 */
function askWords(prompt: string): string {
  const plain = removalWords(prompt);
  const kept = prompt
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, plain.length);
  return kept.toLowerCase() === plain ? kept : plain;
}

/** A piece's trailing comma, semicolon and spaces, gone. */
const trimEnd = (text: string) => text.replace(/[\s,;]+$/, "");

/** One part from one clause, or the clause the rules couldn't read. */
function readOne(piece: string): AskPart | { unread: string } {
  const unread = { unread: piece };
  if (!piece || !ASK_LEAD.test(piece) || BACK.test(piece)) return unread;
  const guess = guessIntent(piece);
  if (!guess || !isPartIntent(guess.id)) return unread;
  if (guess.id === "plan") {
    const removal = removalAsk(piece);
    if (removal) {
      return removal.rest
        ? unread
        : { text: piece, intent: "plan", removal: { ...removal } };
    }
    /* 56c: "replace my Christmas plan with …" is a replace, never a new
     * plan beside it. */
    const replace = replaceAsk(piece);
    if (replace) {
      return replace.rest
        ? unread
        : { text: piece, intent: "plan", replace: { ...replace } };
    }
    /* Review 1's backstop: a removal it can't read is no new plan. */
    if (looksLikeRemoval(piece)) return unread;
  }
  return { text: piece, intent: guess.id };
}

/**
 * Where a clause that leads with an ask's word starts ("… and give me a
 * plan for 8", "…, then put the pernil on the shopping list").
 */
function askBoundary(
  text: string,
): { index: number; tail: string } | undefined {
  for (const clause of text.matchAll(CLAUSE)) {
    const tail = text.slice(clause.index + clause[0].length);
    if (ASK_LEAD.test(tail)) return { index: clause.index, tail };
  }
  return undefined;
}

/** A clause's own lead word, any case. */
const LEAD_WORD = new RegExp(CLAUSE_LEAD.source, "i");

/** `text` read as parts, or the clause the rules couldn't read. */
function readParts(text: string): AskPart[] | { unread: string } {
  const words = askWords(text);
  const removal = removalAsk(words);
  if (removal?.rest) {
    const at = words.length - removal.rest.length;
    const head = trimEnd(words.slice(0, at));
    if (guessIntent(head)?.id === "plan") {
      const rest = readParts(words.slice(at).replace(LEAD_WORD, ""));
      if (!Array.isArray(rest)) return rest;
      const { rest: _rest, ...own } = removal;
      return [{ text: head, intent: "plan", removal: own }, ...rest];
    }
  }
  const cut = askBoundary(words);
  if (cut) {
    const first = readOne(trimEnd(words.slice(0, cut.index)));
    if (!("intent" in first)) return first;
    const rest = readParts(cut.tail);
    return Array.isArray(rest) ? [first, ...rest] : rest;
  }
  const one = readOne(words);
  return "intent" in one ? [one] : one;
}

/**
 * A new list's tail that is no new ask but the list's own exception (56c's
 * Dc11 keeps holding nothing for it): "but drop the cookies", "except the
 * gingerbread", "instead of the pernil".
 */
const EXCEPTION =
  /^(?:but|except|without|minus|other\s+than|apart\s+from|aside\s+from|instead\s+of|leaving\s+out|leave\s+out|not\s+the)\b/;

/**
 * What a compound ask starts with, and where its rest begins: a removal
 * that goes on (55c's `removalAsk` with a `rest`, its head a plan's ask),
 * or (56c) a replace whose new list goes on with a clause of its own ("…
 * and take the turkey off my Thanksgiving plan") — never with an exception
 * to the list, which 56c's Dc11 still answers.
 */
function leadOf(
  prompt: string,
  words: string,
): { lead: "removal" | "replace"; rest: string } | undefined {
  const removal = removalAsk(prompt);
  if (removal?.rest) {
    const head = trimEnd(words.slice(0, words.length - removal.rest.length));
    return guessIntent(head)?.id === "plan"
      ? { lead: "removal", rest: removal.rest }
      : undefined;
  }
  const replace = replaceAsk(prompt);
  if (!replace?.rest || EXCEPTION.test(replace.rest)) return undefined;
  const at = words.toLowerCase().lastIndexOf(replace.rest);
  if (at < 0) return undefined;
  const clause =
    LEAD_WORD.test(replace.rest) || /[,;]\s*$/.test(words.slice(0, at));
  return clause ? { lead: "replace", rest: replace.rest } : undefined;
}

/**
 * The parts of a compound ask (56b), read in code: `undefined` when the ask
 * is no removal or replace that goes on (it runs as before), its parts when
 * each reads as an ask the curator runs, else `unsure`.
 */
export function splitAsk(prompt: string): AskSplit | undefined {
  const words = askWords(prompt);
  const lead = leadOf(prompt, words);
  if (!lead) return undefined;
  const parts = readParts(words);
  if (!Array.isArray(parts)) {
    return { unsure: { ...lead, unread: parts.unread } };
  }
  if (parts.length > PARTS_MAX) {
    return {
      unsure: {
        ...lead,
        unread: parts
          .slice(PARTS_MAX)
          .map((part) => part.text)
          .join(", "),
      },
    };
  }
  return { parts };
}

/* ------------------------------------------------------------------ */
/* Running the parts                                                    */
/* ------------------------------------------------------------------ */

/** What one part's run gave (not itself a compound). */
export type PartOutcome =
  OnlineOutcome | MineOutcome | PlanOutcome | ChangesOutcome;

/** One part as the job's outcome keeps it: one card on `/curator`. */
export interface OutcomePart {
  /** Its words, as asked. */
  ask: string;
  intent: PartIntent;
  /** What it took from an earlier part, in words ("for Thanksgiving, from part 1"). */
  carried?: string[];
  /** Its own answer. */
  text: string;
  outcome: PartOutcome;
  /** Its tool calls' ids (`call_plan_<n>`): the case runner scores them. */
  calls: string[];
}

/** 56b: a compound ask's outcome, one entry per part, in the ask's order. */
export interface PartsOutcome {
  kind: "parts";
  parts: OutcomePart[];
}

/** What a part runs with: an earlier part's occasion and what it took off. */
export type PartContext = PlanCarried;

/** What running one part gives back. */
export interface PartRun {
  text: string;
  outcome: PartOutcome;
  /** A removal part's rows held to come off. */
  removed?: PlanRow[];
}

const COUNT_WORDS = ["", "one", "two", "three", "four"];

/** "“a”, “b” or “c”" */
function quotedOr(names: readonly string[]): string {
  const quoted = names.map((name) => `“${name}”`);
  if (quoted.length <= 1) return quoted[0] ?? "";
  return `${quoted.slice(0, -1).join(", ")} or ${quoted[quoted.length - 1]}`;
}

/** "Give me a plan for 8": a part's words as a heading. */
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The holiday a removal part's plan is for: one its words name, else one
 * the plan it took a dish off is tagged with.
 */
async function removalHoliday(
  run: IntentRun,
  part: AskPart,
  outcome: PartOutcome,
  holidays: readonly HolidayListRow[],
): Promise<string | undefined> {
  const named = holidayIn(part.removal!.plan, holidays);
  if (named) return named;
  const target = "changes" in outcome ? outcome.target : undefined;
  if (!target || target.type !== "group") return undefined;
  const tags = await getGroup(run.ctx, target.slug).then(
    (group) => group.tags ?? [],
    () => [] as string[],
  );
  return holidays.find((holiday) => tags.includes(holiday.slug))?.slug;
}

/**
 * Run a compound ask's parts (56b), in order, each through `runPart` as
 * its own part of `run` (`asPart`), carrying an occasion and what was taken
 * off into a later new plan. The answer lists the parts, then each part's
 * answer under its number.
 */
export async function runCompound(
  run: IntentRun,
  parts: readonly AskPart[],
  runPart: (part: AskPart, context: PartContext) => Promise<PartRun>,
): Promise<{ text: string; outcome: PartsOutcome }> {
  await run.job.log.step(
    "intent.split",
    { parts: parts.length, intents: parts.map((part) => part.intent) },
    async () => undefined,
  );
  const holidays = await holidayList(run.ctx).then(
    (list) => list.holidays,
    () => [] as HolidayListRow[],
  );
  const labelOf = (slug: string) =>
    holidays.find((holiday) => holiday.slug === slug)?.label ?? slug;
  let occasion: { slug: string; from: number } | undefined;
  const leave: LeaveOut & { from: number[] } = {
    slugs: [],
    words: [],
    said: [],
    from: [],
  };
  const done: OutcomePart[] = [];
  for (const [index, part] of parts.entries()) {
    const number = index + 1;
    const context: PartContext = {};
    const carried: string[] = [];
    /* A new plan only: a removal or a replace names its own plan. */
    const newPlan = part.intent === "plan" && !part.removal && !part.replace;
    const own = holidayIn(part.text, holidays);
    if (newPlan && !own && occasion) {
      context.holiday = occasion.slug;
      carried.push(`for ${labelOf(occasion.slug)}, from part ${occasion.from}`);
    }
    if (newPlan && leave.said.length > 0) {
      context.leaveOut = {
        slugs: [...leave.slugs],
        words: [...leave.words],
        said: [...leave.said],
      };
      const from = [...new Set(leave.from)];
      carried.push(
        `leaving out ${leave.said.join(", ")}, which part${from.length === 1 ? "" : "s"} ${from.join(" and ")} take${from.length === 1 ? "s" : ""} off`,
      );
    }
    run.say(`Part ${number} of ${parts.length}: ${part.text}.`);
    const { result, calls } = await run.asPart(part.text, () =>
      runPart(part, context),
    );
    done.push({
      ask: part.text,
      intent: part.intent,
      ...(carried.length > 0 ? { carried } : {}),
      text: result.text,
      outcome: result.outcome,
      calls,
    });
    /* What a later part carries. */
    if (part.removal) {
      const holiday = await removalHoliday(run, part, result.outcome, holidays);
      if (holiday) occasion = { slug: holiday, from: number };
      const rows = (result.removed ?? []).filter((row) => !row.sub);
      for (const row of rows) {
        if (!leave.slugs.includes(row.slug)) leave.slugs.push(row.slug);
      }
      const dishes = dishList(part.removal.dish).map((segment) =>
        segment.join(" and "),
      );
      for (const dish of dishes) {
        const words = nameWords(dish);
        if (words.length > 0) leave.words.push(words);
      }
      /* "anything named “turkey” (Roast Turkey)": the words leave out more
       * than the row held, and say so. */
      leave.said.push(
        `anything named ${quotedOr(dishes)}${rows.length > 0 ? ` (${rows.map((row) => row.name).join(", ")})` : ""}`,
      );
      leave.from.push(number);
    } else if (own) {
      occasion = { slug: own, from: number };
    }
  }

  const count = COUNT_WORDS[done.length] ?? String(done.length);
  const lines = [
    run.hold
      ? `I read ${count} things in your ask. Each is held on its own, to save or skip by itself:`
      : `I read ${count} things in your ask, and did each in turn:`,
    "",
    ...done.map(
      (part, index) =>
        `${index + 1}. ${part.ask}${part.carried ? ` (${part.carried.join("; ")})` : ""}`,
    ),
  ];
  done.forEach((part, index) => {
    lines.push("", `**${index + 1}. ${sentence(part.ask)}**`, "", part.text);
  });
  return { text: lines.join("\n"), outcome: { kind: "parts", parts: done } };
}
