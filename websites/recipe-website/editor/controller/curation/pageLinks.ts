/**
 * 50e: a page's links to the other recipes its recipe may use, found where
 * the page's HTML is — `importPage` and the form's import — and kept on the
 * reading as `linked` for the import to follow (`followLinked`) or not.
 * Its own module so the form's import loads it without the seat.
 */
import {
  findLinkedRecipes,
  linkedLineTexts,
  MAX_LINKED_RECIPES,
  type LinkedCandidate,
} from "recipe-website-common/util/linkedRecipes";
import { fold } from "recipe-website-common/util/fold";
import type { ApplyLlmResult } from "../llm/importWithLlm";
import { isTestAllowedUrl } from "../urlGuard";

/**
 * The reading with its page's linked-recipe links as `linked`
 * (`findLinkedRecipes`). A page with no recipe body, or several recipes,
 * has none.
 */
export function withLinkedLinks(
  applied: ApplyLlmResult,
  pageUrl: string,
  html: string,
  /** 62a: the form's pick list takes more (`LINKED_PICK_MAX`, Da1). */
  { max }: { max?: number } = {},
): ApplyLlmResult {
  const recipe = applied.recipe;
  if (applied.recipes || !recipe || recipe.partial) return applied;
  if (!(recipe.ingredients ?? []).some((entry) => entry.type !== "heading")) {
    return applied;
  }
  try {
    const linked = findLinkedRecipes(html, pageUrl, {
      ...linkedLineTexts(recipe.ingredients),
      /* 46a: only a test's fixture host keeps its private links. */
      allowPrivateLinks: isTestAllowedUrl(pageUrl),
      ...(max ? { max } : {}),
    });
    return linked.candidates.length || linked.skipped.length
      ? { ...applied, linked }
      : applied;
  } catch {
    /* A page the link reader cannot walk still imports. */
    return applied;
  }
}

/** 62h review (Dh2): a link's words or address name a dough, crust or pastry. */
const NAMES_DOUGH =
  /\b(?:doughs?|crusts?|pastry|pastries|pie shells?|shortcrust)\b/;

function linkNamesDough(candidate: LinkedCandidate): boolean {
  let path = "";
  try {
    path = decodeURIComponent(new URL(candidate.url).pathname);
  } catch {
    path = candidate.url;
  }
  return NAMES_DOUGH.test(
    fold(`${candidate.text} ${path}`).replace(/[-_/.+]+/g, " "),
  );
}

/**
 * 62h review (Dh2): `page_inspect`'s `linked` — the page's linked recipes
 * (found with room to spare, `LINKED_PICK_MAX`) with an ingredient line's
 * link to a dough, crust or pastry first, then the finder's own order, cut
 * to `max` (`MAX_LINKED_RECIPES`): the curator reads a dough line by its
 * link, so a page linking five sauces before its dough never loses it to
 * the cap.
 */
export function inspectLinked(
  candidates: readonly LinkedCandidate[],
  max: number = MAX_LINKED_RECIPES,
): LinkedCandidate[] {
  const dough = (candidate: LinkedCandidate) =>
    candidate.where === "ingredient" && linkNamesDough(candidate);
  return [
    ...candidates.filter(dough),
    ...candidates.filter((candidate) => !dough(candidate)),
  ].slice(0, max);
}
