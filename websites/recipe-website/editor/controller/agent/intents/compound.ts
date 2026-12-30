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
 *    or `runPlanReplace` for a replace, with `rest` and `unread`). The one
 *    part that may point back is the shopping list's ("put them on my
 *    list"): it takes what the nearest part before it gave (`before.ts`), a
 *    plan still held included. An ask that only ends that way ("plan three
 *    dinners and put them on my list") is split too (`tailSplit`).
 * 3. **Context carried** (`runCompound`). A later part that makes a new
 *    plan and names no occasion takes the one an earlier part named (the
 *    plan's holiday by its words, else the plan's holiday tag): "a plan for
 *    8" after "the Thanksgiving plan" is a Thanksgiving plan for 8. A new
 *    plan for that same occasion leaves out what an earlier part took off
 *    (review 2): the rows held to come off and a recipe named exactly as
 *    the dish, nothing when the part found no row; others that share the
 *    dish's words ("Turkey Gravy") are named in its answer, never dropped.
 *    The answer says what was carried.
 * 4. **Each part through its own intent, in one job** (`IntentRun.asPart`):
 *    its writes held, its calls its own (D2) — but for 53b's one exception:
 *    an online part approves its own preferred-source picks as a
 *    standalone search does (57b, Db1, Roger's 56 b06; 56b's Db10 kept
 *    them held). The answer lists the parts, then each part's own answer
 *    under its number; the outcome (`PartsOutcome`) is one entry per part, each
 *    its own card (`ResultCards`), saved or skipped by itself.
 * 5. **One ask per line** (57a, Roger's 56 b01). An ask of two or more
 *    non-empty lines (`askLines`, list markers stripped) is split by its
 *    lines, always: each line is a part. A line that itself leads with a
 *    removal or a replace and goes on is split further, as above; any
 *    other line is one part, read by `readOne` without `ASK_LEAD` (the
 *    person said it's an ask) but with `BACK`, the part intents and (in
 *    `runAsked`) the web-search check. One line it can't read holds
 *    nothing and the answer names that line (`LineUnread`, `linesAnswer`);
 *    more than `ASK_LINES_MAX` parts is said, never run. Context carries
 *    down the lines as it does down an ask's parts. Its edges (Da10): a
 *    heading ending in ":" and its list are one ask (`askLines`); a line
 *    the rules guess as the open loop's sends the whole ask down the old
 *    path (`lineAsks`); a line that goes on from the one before ("that use
 *    a slow cooker") is the one named; and one line splits into at most
 *    `PARTS_MAX` parts, as a single-line ask does.
 */
import { nameWords } from "recipe-website-common/util/closeRecipeName";
import { getGroup } from "../../curation/groups";
import { holidayList, type HolidayListRow } from "../../curation/holidays";
import { outcomeThings, type ThingsBefore } from "./before";
import { GIVES_THINGS, guessIntent, lineAsks, PLANNED_INTENTS } from "./guess";
import { listRefAsk, listRefTail } from "./listRef";
import type { CompareOutcome } from "./compare";
import type { ChangesOutcome } from "./lists";
import type { MineOutcome } from "./mine";
import type { OnlineOutcome } from "./online";
import type { ReadyOutcome } from "./ready";
import {
  holidayIn,
  leftOut,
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
import { ASK_LINES_MAX, quoteLine, type AskLine } from "./lines";

/** The intents a part may take: those a plan in code runs. */
export type PartIntent =
  | "online"
  | "mine"
  | "plan"
  | "homepage"
  | "pantry"
  | "shopping"
  | "ready"
  | "compare";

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
  /**
   * "Put them on my list": it takes what an earlier part gave (`before.ts`),
   * so the split refuses it with nothing before it.
   */
  back?: true;
  /** 57a: the line it came from (1-based), in an ask of several lines. */
  line?: number;
}

/**
 * 57a: why an ask of several lines holds nothing — the line (1-based) it
 * couldn't read or run, and why when the rules know; or, with no `line`,
 * more parts than `ASK_LINES_MAX`.
 */
export interface LineUnread {
  /** How many lines the ask had. */
  lines: number;
  line?: number;
  /** That line's words, as asked (its list marker gone). */
  text?: string;
  /** The piece of that line not read, when the line itself goes on. */
  piece?: string;
  /**
   * `back`: it points back at another line; `loop`: an intent the open
   * loop runs (tags, a page's address); `offline`: it needs a web search
   * there isn't; `continues`: it goes on from the line before (Da10 c);
   * `cap`: more than `ASK_LINES_MAX` parts — or, with a `piece`, one line
   * past `PARTS_MAX` (the piece is what's past it).
   */
  why?: "back" | "loop" | "offline" | "continues" | "cap";
  /** With `cap`: how many parts the lines came to, when more than lines. */
  parts?: number;
}

/**
 * How an ask splits: into two or more parts, or `unsure` — the ask goes on
 * past a removal (`rest`), and `unread` is the part the rules couldn't read
 * as an ask of its own — or (57a) `lineUnread`: an ask of several lines,
 * one of which can't be read or run.
 */
export type AskSplit =
  | {
      parts: AskPart[];
      /** 57a: the ask was split by its lines, this many. */
      lines?: number;
    }
  | {
      unsure: {
        /** What the ask starts with: a removal (55c) or a replace (56c). */
        lead: "removal" | "replace";
        rest: string;
        unread: string;
      };
    }
  | { lineUnread: LineUnread };

/**
 * The words a part may lead with: an ask's own ("give me", "put", "I
 * bought", "what can I make"), after "please", "can you" and the like. A
 * clause that leads with none of them ("and the stuffing", "and the rolls")
 * is the part before's.
 */
const ASK_LEAD =
  /^(?:(?:please|pls|ok|okay|so|now|also|then|can you|could you|would you|will you|i want to|i'?d like to)[\s,]+)*(?:take|remove|drop|delete|cut|scrap|nix|get rid of|give|make|plan|build|put|add|feature|unfeature|tick|check|cross|mark|find|search|show|tell|list|import|tag|replace|swap|redo|start|buy|let'?s|lets|i|we|what|which|ready|group|split|get(?=\s(?:(?!\b(?:and|then)\b)[^,;])*\bready\b))\b/i;

/**
 * Words that point back at another part ("put it on the shopping list",
 * "make the new plan for 8", review 4: "make that plan for 8", "make the
 * plan for 8"): such a part can't run on its own. "A plan for 8" is new.
 */
const BACK =
  /\b(?:it|them|those|these|that one|this one|the same|the new (?:plan|one|list|menu)|(?:that|this|the|same) (?:plan|menu)s?)\b/i;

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

/**
 * A piece's closing words gone: a trailing comma, semicolon, full stop and
 * spaces, and a "please" or "thanks" before them (review 1: "… plan.
 * Then …", "… plan, please, and …").
 */
const trimEnd = (text: string) =>
  text
    .replace(/[\s,;.!?]+$/, "")
    .replace(/(?:^|[\s,;]+)(?:please|pls|thanks|thank you)$/i, "")
    .replace(/[\s,;.!?]+$/, "");

/**
 * One part from one clause, or the clause the rules couldn't read. A
 * `wholeLine` (57a) needs no ask's word to lead it: the person put it on a
 * line of its own.
 */
function readOne(
  piece: string,
  {
    wholeLine = false,
    list = false,
  }: {
    wholeLine?: boolean;
    /** Da10 (a): a heading and its list, whose "these" is the list. */
    list?: boolean;
  } = {},
): AskPart | { unread: string } {
  const unread = { unread: piece };
  /* "Put them on my list" names what an earlier part gave: read, and
   * `backed` checks there is one. */
  if (piece && listRefAsk(piece)) {
    return { text: piece, intent: "shopping", back: true };
  }
  if (
    !piece ||
    (!wholeLine && !ASK_LEAD.test(piece)) ||
    (!list && BACK.test(piece))
  ) {
    return unread;
  }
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
      /* Review 1: the part read from its own words, so its plan phrase
       * never keeps the ask's "." or ", please". */
      const own = removalAsk(head);
      if (!own || own.rest) return { unread: head };
      const rest = readParts(words.slice(at).replace(LEAD_WORD, ""));
      if (!Array.isArray(rest)) return rest;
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
 * Why the rules couldn't read `text` as a part, when they know (57a): it
 * points back at another part, or the open loop runs it.
 */
function whyUnread(text: string, list = false): "back" | "loop" | undefined {
  if (!list && BACK.test(text)) return "back";
  const guess = guessIntent(text);
  return guess && !isPartIntent(guess.id) ? "loop" : undefined;
}

/**
 * A line's opening words that go on from the line before (Da10 c): "that
 * use a slow cooker", "and the stuffing", "for 8". Asked only of a line
 * the rules couldn't read.
 */
const CONTINUES =
  /^(?:that|which|who|whose|where|when|while|with|without|using|and|or|but|nor|plus|including|for|from|to|in|so|because|since|than|as|like|except|preferably|ideally)\b/i;

/**
 * One line of an ask of several (57a): split further when it leads with a
 * removal or a replace and goes on (56b), at most `PARTS_MAX` parts as a
 * single-line ask (Da12), else one part read without `ASK_LEAD`; or the
 * piece the rules couldn't read, or the parts past the cap.
 */
function readLine({
  text: line,
  list,
}: AskLine): AskPart[] | { unread: string; cap?: true } {
  const words = askWords(line);
  if (leadOf(line, words)) {
    const parts = readParts(words);
    if (Array.isArray(parts) && parts.length > PARTS_MAX) {
      return {
        unread: parts
          .slice(PARTS_MAX)
          .map((part) => part.text)
          .join(", "),
        cap: true,
      };
    }
    return parts;
  }
  const one = readOne(words, { wholeLine: true, list: list === true });
  return "intent" in one ? [one] : one;
}

/** An ask of several lines, each read as its own part or parts (57a). */
function splitLines(lines: readonly AskLine[]): AskSplit {
  if (lines.length > ASK_LINES_MAX) {
    return { lineUnread: { lines: lines.length, why: "cap" } };
  }
  const parts: AskPart[] = [];
  for (const [index, line] of lines.entries()) {
    const read = readLine(line);
    if (!Array.isArray(read)) {
      return { lineUnread: lineUnread(lines, index, read) };
    }
    parts.push(...read.map((part) => ({ ...part, line: index + 1 })));
    const back = unbacked(parts);
    if (back) {
      return {
        lineUnread: {
          lines: lines.length,
          line: index + 1,
          text: line.text,
          ...(back.text !== askWords(line.text) ? { piece: back.text } : {}),
          why: "back",
        },
      };
    }
  }
  if (parts.length > ASK_LINES_MAX) {
    return {
      lineUnread: { lines: lines.length, why: "cap", parts: parts.length },
    };
  }
  return { parts, lines: lines.length };
}

/**
 * The line to name for line `index` (0-based) the rules couldn't read
 * (57a). Da10 (c): when the next line goes on from this one and can't be
 * read either ("Find 3 pulled pork recipes" / "that use a slow cooker"),
 * the next line is named — the person broke one ask over two lines — and
 * a line that itself goes on from the one before is named as such.
 */
function lineUnread(
  lines: readonly AskLine[],
  index: number,
  read: { unread: string; cap?: true },
): LineUnread {
  const line = lines[index].text;
  const next = lines[index + 1];
  const piece = read.unread !== askWords(line) ? read.unread : undefined;
  if (
    !read.cap &&
    !piece &&
    whyUnread(line, lines[index].list) === undefined &&
    next !== undefined &&
    CONTINUES.test(next.text) &&
    !Array.isArray(readLine(next))
  ) {
    return {
      lines: lines.length,
      line: index + 2,
      text: next.text,
      why: "continues",
    };
  }
  const why: LineUnread["why"] = read.cap
    ? "cap"
    : !piece && index > 0 && CONTINUES.test(line)
      ? "continues"
      : whyUnread(piece ?? line, !piece && lines[index].list);
  return {
    lines: lines.length,
    line: index + 1,
    text: line,
    ...(piece ? { piece } : {}),
    ...(why ? { why } : {}),
  };
}

/**
 * What an ask of several lines answers when it holds nothing (57a, D4):
 * how many asks it read, and the line it couldn't — quoted — and why.
 */
export function linesAnswer(unread: LineUnread): string {
  if (unread.line === undefined) {
    const came =
      unread.parts !== undefined && unread.parts > unread.lines
        ? ` (${unread.parts} things in all)`
        : "";
    return `I read ${unread.lines} asks, one per line${came}, and I take at most ${ASK_LINES_MAX} at once, so I changed nothing. Send them as two asks.`;
  }
  const head = `I read ${unread.lines} asks; line ${unread.line} (“${quoteLine(unread.text ?? "")}”)`;
  if (unread.piece) {
    /* A line that goes on (56b's split within it): the piece it couldn't. */
    const piece = `“${quoteLine(unread.piece)}”`;
    if (unread.why === "cap") {
      /* Da12: one line past `PARTS_MAX`, as a single-line ask is. */
      return `${head} goes on past ${PARTS_MAX} things, the most one line takes, so I changed nothing: ${piece} is past them. Put each ask on a line of its own.`;
    }
    const why =
      unread.why === "back"
        ? `${piece} points back at another part, and one part can't use what another one does yet`
        : unread.why === "loop"
          ? `${piece} is for the open loop (tags, collections, a page's address), which runs only as an ask of its own`
          : `I couldn't tell what ${piece} asks for on its own`;
    return `${head} I couldn't read, so I changed nothing: ${why}. Put each ask on a line of its own.`;
  }
  switch (unread.why) {
    case "back":
      return `${head} points back at another line, so I changed nothing: one line can't use what another one does yet. Say what it means (“put the pernil on the shopping list”), or ask it once the rest is done.`;
    case "loop":
      return `${head} can't run with the others, so I changed nothing: it's for the open loop (tags, collections, a page's address), which runs only as an ask of its own. Ask it by itself.`;
    case "continues":
      return `${head} goes on from the line before, so I changed nothing: put one whole ask on each line.`;
    case "offline":
      return `${head} can't run here, so I changed nothing: it finds recipes on the web, and there is no web search here (RECIPE_SEARCH_URL).`;
    default:
      return `${head} I couldn't read, so I changed nothing. Put one whole ask on each line, in plain words, like “put the pernil on the shopping list”.`;
  }
}

/**
 * The first part that points back with nothing before it to point at. A dish
 * taken off a plan gives nothing: "it" may be the dish as well as the plan.
 */
function unbacked(parts: readonly AskPart[]): AskPart | undefined {
  return parts.find(
    (part, index) =>
      part.back &&
      !parts
        .slice(0, index)
        .some((each) => !each.removal && GIVES_THINGS.has(each.intent)),
  );
}

/**
 * "Plan three dinners and put them on my shopping list": one ask that ends by
 * putting what it gave on the list, as two parts. Only when the words before
 * read as an ask that gives something; anything else runs as it did.
 */
function tailSplit(prompt: string): AskSplit | undefined {
  const tail = listRefTail(prompt);
  if (!tail) return undefined;
  const head = readOne(trimEnd(tail.head), { wholeLine: true });
  if (!("intent" in head) || head.back || !GIVES_THINGS.has(head.intent)) {
    return undefined;
  }
  return {
    parts: [head, { text: trimEnd(tail.tail), intent: "shopping", back: true }],
  };
}

/**
 * The parts of a compound ask (56b), read in code: `undefined` when the ask
 * is no removal or replace that goes on (it runs as before), its parts when
 * each reads as an ask the curator runs, else `unsure`. 57a: an ask of two
 * or more lines is split by its lines (`splitLines`): its parts, or
 * `lineUnread`. One ask — a single line, a heading and its list, or lines
 * one of which is the open loop's (`lineAsks`, Da10) — is read exactly as
 * before.
 */
export function splitAsk(prompt: string): AskSplit | undefined {
  const lines = lineAsks(prompt);
  if (lines) return splitLines(lines);
  const words = askWords(prompt);
  const lead = leadOf(prompt, words);
  if (!lead) return tailSplit(prompt);
  const parts = readParts(words);
  if (Array.isArray(parts)) {
    const back = unbacked(parts);
    if (back) return { unsure: { ...lead, unread: back.text } };
  }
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
  | OnlineOutcome
  | MineOutcome
  | PlanOutcome
  | ChangesOutcome
  | ReadyOutcome
  | CompareOutcome;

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

/**
 * What a part runs with: an earlier part's occasion and what it took off —
 * and, for a part that points back ("put them on my list"), what that part
 * gave.
 */
export type PartContext = PlanCarried & { before?: ThingsBefore };

/** What running one part gives back. */
export interface PartRun {
  text: string;
  outcome: PartOutcome;
  /** A removal part's rows held to come off. */
  removed?: PlanRow[];
}

const COUNT_WORDS = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
];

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
    (detail) => detail.group.tags ?? [],
    () => [] as string[],
  );
  return holidays.find((holiday) => tags.includes(holiday.slug))?.slug;
}

/** What a removal part took off, for a later new plan (56b). */
interface TakenOff {
  from: number;
  /** The holiday of the plan it took a dish off, if any. */
  holiday?: string;
  /** The rows held to come off (none when the plan didn't have the dish). */
  rows: PlanRow[];
  /** Each dish's words, as the ask said it. */
  words: string[][];
}

/**
 * What a later new plan leaves out (review 2, the conservative rule): the
 * rows the earlier parts actually took off, and a recipe named exactly as
 * such a part's dish. A part that found no row carries nothing.
 */
function leaveOutOf(removals: readonly TakenOff[]): LeaveOut | undefined {
  const found = removals.filter((each) => each.rows.length > 0);
  if (found.length === 0) return undefined;
  const rows = [
    ...new Map(
      found.flatMap((each) => each.rows).map((row) => [row.slug, row]),
    ).values(),
  ];
  return {
    slugs: rows.map((row) => row.slug),
    words: found.flatMap((each) => each.words),
    said: [joinNames(rows.map((row) => row.name))],
  };
}

/**
 * The new plan's recipes that share every word of a dish an earlier part
 * took off and that it didn't leave out (review 2): "Turkey Gravy", after
 * "take the turkey off". The answer names them; it never drops them.
 */
function stillOn(
  removals: readonly TakenOff[],
  outcome: PartOutcome,
  leave: LeaveOut | undefined,
): string[] {
  if (outcome.kind !== "plan" || !("items" in outcome)) return [];
  const words = removals.flatMap((each) => each.words);
  if (words.length === 0) return [];
  const names: string[] = [];
  for (const item of outcome.items) {
    const name = item.name ?? item.slug;
    if (leftOut(leave, { slug: item.slug, name })) continue;
    const own = new Set(nameWords(name));
    if (words.some((dish) => dish.every((word) => own.has(word)))) {
      if (!names.includes(name)) names.push(name);
    }
  }
  return names;
}

/** "a", "a and b", "a, b and c" */
function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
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
  const removals: TakenOff[] = [];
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
    /* Review 3: only what was taken off a plan for this plan's occasion. */
    const holiday = own ?? context.holiday;
    const same = newPlan
      ? removals.filter((each) => holiday && each.holiday === holiday)
      : [];
    const leave = leaveOutOf(same);
    if (leave) {
      context.leaveOut = leave;
      const from = [
        ...new Set(
          same.filter((each) => each.rows.length > 0).map((each) => each.from),
        ),
      ];
      carried.push(
        `leaving out ${leave.said.join(", ")}, which part${from.length === 1 ? "" : "s"} ${from.join(" and ")} take${from.length === 1 ? "s" : ""} off`,
      );
    }
    if (part.back) {
      /* The nearest part before it that gave something. */
      for (let at = done.length - 1; at >= 0; at -= 1) {
        const own = done[at];
        const things = outcomeThings(
          own.outcome,
          run.heldWrites.filter((call) => own.calls.includes(call.id)),
          new Map(),
          { hold: run.hold },
        );
        if (!things) continue;
        context.before = things;
        carried.push(`what part ${at + 1} gave`);
        break;
      }
    }
    run.say(`Part ${number} of ${parts.length}: ${part.text}.`);
    const { result, calls } = await run.asPart(part.text, () =>
      runPart(part, context),
    );
    /* Review 2: others that share a dish's words are named, not left out. */
    const still = newPlan ? stillOn(same, result.outcome, leave) : [];
    const text =
      still.length > 0
        ? `${result.text}\n\n**Heads up:** ${joinNames(still)} ${still.length === 1 ? "is" : "are"} still on this plan; say if you want ${still.length === 1 ? "it" : "them"} off.`
        : result.text;
    done.push({
      ask: part.text,
      intent: part.intent,
      ...(carried.length > 0 ? { carried } : {}),
      text,
      outcome: result.outcome,
      calls,
    });
    /* What a later part carries. */
    if (part.removal) {
      const its = await removalHoliday(run, part, result.outcome, holidays);
      if (its) occasion = { slug: its, from: number };
      const dishes = dishList(part.removal.dish).map((segment) =>
        segment.join(" and "),
      );
      removals.push({
        from: number,
        ...(its ? { holiday: its } : {}),
        rows: (result.removed ?? []).filter((row) => !row.sub),
        words: dishes
          .map((dish) => nameWords(dish))
          .filter((words) => words.length > 0),
      });
    } else if (own) {
      occasion = { slug: own, from: number };
    }
  }

  const count = COUNT_WORDS[done.length] ?? String(done.length);
  /* 57b (Db5): an online part's picks the curator imported itself. */
  const byCurator = done.some(
    (part) =>
      part.outcome.kind === "online" &&
      (part.outcome.auto ?? []).some((item) => item.state === "applied"),
  );
  const lines = [
    run.hold
      ? `I read ${count} things in your ask. Each is held on its own, to save or skip by itself${byCurator ? ", but for what the curator imported itself from your preferred sources, said in its part" : ""}:`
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
