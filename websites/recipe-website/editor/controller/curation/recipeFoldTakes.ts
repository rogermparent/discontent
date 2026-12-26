/**
 * What the recipe that stays can take over from the one folded into it.
 *
 * The kept recipe is never rewritten: its ingredients, steps and everything
 * it already says stay as they are. This only offers what it lacks — a photo,
 * its times, notes — each one a tick a person sees before anything happens.
 *
 * What starts ticked: nothing that could be wrong. Tags, notes, a missing
 * photo and the other's link are true of the dish either way. Servings,
 * times and the source describe one particular write-up, so they start
 * ticked only when the two recipes are made of the same things.
 *
 * Pure.
 */
import type { Recipe } from "recipe-website-common/controller/types";
import { formatDurationLong } from "recipe-website-common/util/formatDuration";
import { hostnameLabel } from "recipe-website-common/util/hostnameLabel";
import { stripMarkup } from "recipe-website-common/util/ingredientNames";
import {
  cleanNotes,
  NOTE_MAX_CHARS,
  NOTES_MAX,
} from "recipe-website-common/util/recipeNotes";
import { sourceUrlKey } from "recipe-website-common/util/sourceUrlKey";

export const TAKE_KEYS = [
  "photo",
  "description",
  "servings",
  "times",
  "drink",
  "video",
  "source",
  "link",
  "tags",
  "notes",
] as const;

export type TakeKey = (typeof TAKE_KEYS)[number];

export interface Take {
  key: TakeKey;
  /** "Its photo", "3 tags". */
  label: string;
  /** What it is, in words, where the label doesn't say. */
  details?: string[];
  /** Tag slugs, for the page to show by their names. */
  tags?: string[];
  /** Ticked to begin with. */
  on: boolean;
}

const HAS_TIME = ["prepTime", "cookTime", "totalTime"] as const;

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

function hasTimes(recipe: Recipe): boolean {
  return HAS_TIME.some((field) => Boolean(recipe[field]));
}

function newTags(keep: Recipe, folded: Recipe): string[] {
  const has = new Set(keep.tags ?? []);
  return [...new Set(folded.tags ?? [])].filter((tag) => !has.has(tag));
}

function newNotes(keep: Recipe, folded: Recipe): string[] {
  const words = (note: string) => note.replace(/\s+/g, " ").toLowerCase();
  const kept = cleanNotes(keep.notes);
  const has = new Set(kept.map(words));
  return cleanNotes(folded.notes)
    .filter((note) => !has.has(words(note)))
    .slice(0, Math.max(0, NOTES_MAX - kept.length));
}

/** The folded recipe's own link as a note, when the kept one cites another page. */
function linkNote(keep: Recipe, folded: Recipe): string | undefined {
  const url = folded.source?.url;
  const key = url ? sourceUrlKey(url) : undefined;
  if (!url || !key || !isText(keep.source?.url)) return undefined;
  if (sourceUrlKey(keep.source!.url) === key) return undefined;
  const notes = cleanNotes(keep.notes);
  if (notes.length >= NOTES_MAX || notes.some((note) => note.includes(url))) {
    return undefined;
  }
  const name = (folded.source?.name || hostnameLabel(url) || "Another page")
    .replace(/[[\]\\]/g, "")
    .trim();
  const target = url.replace(
    /[()\s<>]/g,
    (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
  );
  const note = `Another version: [${name}](${target})`;
  return note.length <= NOTE_MAX_CHARS ? note : undefined;
}

/** What the kept recipe could take, in the order it is shown. */
export function offerTakes(
  keep: Recipe,
  folded: Recipe,
  /** The two are made of the same things. */
  alike: boolean,
): Take[] {
  const takes: Take[] = [];
  if (isText(folded.image)) {
    takes.push(
      isText(keep.image)
        ? { key: "photo", label: "Its photo, in place of this one", on: false }
        : { key: "photo", label: "Its photo", on: true },
    );
  }
  if (!isText(keep.description) && isText(folded.description)) {
    takes.push({
      key: "description",
      label: "Its description",
      details: [stripMarkup(folded.description)],
      on: alike,
    });
  }
  if (!isText(keep.recipeYield) && isText(folded.recipeYield)) {
    takes.push({
      key: "servings",
      label: "What it makes",
      details: [stripMarkup(folded.recipeYield)],
      on: alike,
    });
  }
  if (!hasTimes(keep) && hasTimes(folded)) {
    const words = { prepTime: "Prep", cookTime: "Cook", totalTime: "Total" };
    takes.push({
      key: "times",
      label: "Its times",
      details: HAS_TIME.flatMap((field) =>
        folded[field]
          ? [`${words[field]} ${formatDurationLong(folded[field]!)}`]
          : [],
      ),
      on: alike,
    });
  }
  if (!keep.drink && folded.drink) {
    takes.push({
      key: "drink",
      label: "How it is mixed and served",
      details: Object.values(folded.drink).filter(isText),
      on: alike,
    });
  }
  if (!isText(keep.video) && isText(folded.video)) {
    takes.push({ key: "video", label: "Its video", on: alike });
  }
  if (!isText(keep.source?.url) && isText(folded.source?.url)) {
    takes.push({
      key: "source",
      label: "Where it came from",
      details: [folded.source!.name || hostnameLabel(folded.source!.url) || ""],
      on: alike,
    });
  }
  const link = linkNote(keep, folded);
  if (link) {
    takes.push({
      key: "link",
      label: "Its link, as a note",
      details: [folded.source!.name || hostnameLabel(folded.source!.url) || ""],
      on: true,
    });
  }
  const tags = newTags(keep, folded);
  if (tags.length > 0) {
    takes.push({
      key: "tags",
      label: tags.length === 1 ? "Its other tag" : "Its other tags",
      tags,
      on: true,
    });
  }
  const notes = newNotes(keep, folded);
  if (notes.length > 0) {
    takes.push({
      key: "notes",
      label: notes.length === 1 ? "Its note" : `Its ${notes.length} notes`,
      details: notes.map(stripMarkup),
      on: true,
    });
  }
  return takes;
}

/**
 * The kept recipe's record with what was ticked. `image` and `video` name the
 * folded recipe's files; the caller moves the files themselves. A take that
 * isn't on offer is ignored, so a stale tick can never overwrite anything.
 */
export function applyTakes(
  keep: Recipe,
  folded: Recipe,
  ticked: ReadonlySet<TakeKey>,
): Recipe {
  const offered = new Set(offerTakes(keep, folded, true).map(({ key }) => key));
  const take = (key: TakeKey) => ticked.has(key) && offered.has(key);
  const next: Recipe = { ...keep };
  if (take("photo")) next.image = folded.image;
  if (take("description")) next.description = folded.description;
  if (take("servings")) next.recipeYield = folded.recipeYield;
  if (take("times")) {
    for (const field of HAS_TIME) {
      if (folded[field]) next[field] = folded[field];
    }
  }
  if (take("drink")) next.drink = folded.drink;
  if (take("video")) {
    next.video = folded.video;
    /* "The page has a video" is said only of a recipe without one. */
    delete next.pageVideo;
  }
  if (take("source")) {
    next.source = folded.source;
    /* The page's own label goes with the page (`Recipe.nutrition`). */
    if (folded.nutrition) next.nutrition = folded.nutrition;
    if (folded.pageVideo && !next.video) next.pageVideo = true;
  }
  if (take("tags")) {
    next.tags = [...(keep.tags ?? []), ...newTags(keep, folded)];
  }
  const link = take("link") ? linkNote(keep, folded) : undefined;
  const notes = [
    ...cleanNotes(keep.notes),
    ...(take("notes") ? newNotes(keep, folded) : []),
    ...(link ? [link] : []),
  ].slice(0, NOTES_MAX);
  if (notes.length > cleanNotes(keep.notes).length) next.notes = notes;
  return next;
}
