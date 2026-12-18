/**
 * ⌘K's hand-off to the curator (epic 44, 44d): does a typed input read like
 * a fetch request — "find …", "grab …", "get me …", "import …", "fetch
 * …", "look up …", "add … recipes"? Then the palette offers a row "Ask the
 * curator: “…”" that opens `/curator` with the ask filled in, never
 * started (Ed6). Ask (43q) keeps questions: the palette never snaps the
 * highlight to this row, so its Enter rules (`question.ts`) stand; only a
 * lone hand-off row gets cmdk's first-row highlight, and Enter opens it.
 *
 * A search stays a search: query syntax (`tag:`, `-word`, `( )`) is never
 * a request, nor is the verb alone ("import", "find").
 *
 * 66a (Roger: the home search bar's Ask is "enough ui", so it must reach
 * the curator): an ask is also offered when the curator's own intent guess
 * — the rules `/curator` runs for `auto` (`guessAsk`, 51d) — names an
 * intent other than the open loop's (`any`): "plan dinners for the week",
 * "take the eggs off my list", "get the pernil ready to cook". The guess
 * goes in the hand-off as `?intent=`, so `/curator` opens on it. The same
 * rule serves ⌘K and the homepage's Ask, so they agree.
 *
 * Browser-safe: the palette's code loads it, and the guess is the pure one
 * 51d's intent row already loads.
 */
import { guessAsk, type AgentIntent } from "./intents/guess";

/** Query syntax, as `question.ts` reads it: a field, a negation, a parenthesis. */
const SYNTAX = /(?:^|\s)-\S|\b[a-z]+:(?!\/\/)|[()]/i;

/** Openers that ask for something fetched, with at least one word after. */
const OPENERS = /^(?:find|grab|get\s+me|import|fetch|look\s+up)\s+\S/i;

/** "add … recipes": a request to bring recipes in. */
const ADD_RECIPES = /^add\s+(?:\S+\s+)*?recipes?\b/i;

/**
 * The intent the curator's rules guess for `text` (66a), when it is one a
 * hand-off names: never the open loop's `any` (a page's address), and
 * never for query syntax or a bare word.
 */
export function curatorIntent(text: string): AgentIntent | undefined {
  const trimmed = text.trim();
  /* A bare word ("import", "plan") is no ask, as the openers say. */
  if (!/\S\s+\S/.test(trimmed) || SYNTAX.test(trimmed)) return undefined;
  const id = guessAsk(trimmed)?.id;
  return id && id !== "any" ? id : undefined;
}

/** Whether `text` reads like a request for the curator. */
export function curatorOffers(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || SYNTAX.test(trimmed)) return false;
  return (
    OPENERS.test(trimmed) ||
    ADD_RECIPES.test(trimmed) ||
    curatorIntent(trimmed) !== undefined
  );
}

/**
 * An ask that opens on a verb the curator acts on (66a review): plan,
 * take off, remove, get … ready, feature, put, add, tag, replace, "I
 * bought". The rest of a guess ("christmas menu", "recipes with lime",
 * "dinners for two") is offered, never sent on Enter.
 */
const LEADING_VERB =
  /^(?:plan|take|remove|get|feature|put|add|tag|replace|organi[sz]e|(?:i|we)\s+(?:just\s+)?(?:bought|got|picked\s+up|used\s+up|ran\s+out))\s+\S/i;

/**
 * Whether Enter in the homepage's Ask goes to the curator rather than Ask
 * (66a review, ⌘K's restraint: its curator row takes Enter only when it is
 * the only row). Only an explicit request: one of the openers ("find …",
 * "import …", "add … recipes"), or an ask the guess places that opens on
 * the curator's own verb ("plan dinners for the week", "take the eggs off
 * my list", "get the pernil ready to cook"). Everything else the guess
 * places is offered as a link and Enter stays Ask's.
 */
export function curatorTakesEnter(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || SYNTAX.test(trimmed)) return false;
  return (
    OPENERS.test(trimmed) ||
    ADD_RECIPES.test(trimmed) ||
    (LEADING_VERB.test(trimmed) && curatorIntent(trimmed) !== undefined)
  );
}

/**
 * Where the row goes: `/curator` with the ask filled in (not started) and,
 * since 66a, the intent its rules guess (`?intent=`), when there is one.
 */
export function curatorHref(text: string): string {
  const prompt = text.trim();
  if (!prompt) return "/curator";
  const intent = curatorIntent(prompt);
  return `/curator?prompt=${encodeURIComponent(prompt)}${intent ? `&intent=${intent}` : ""}`;
}
