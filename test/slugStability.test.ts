// Slugs are identities: a recipe's file, its URL, every group item and link
// that names it, and a tag's `/tags/<slug>` page. Since dependency wave 2e
// they are **stored identities; the generator only proposes**:
//
// - every key derived on read (a tag's page and index key, a term, a `tag:`
//   search, an alternative's pick, a fill-in) is the frozen `slugKey` —
//   slugify 3.0.1 kept in the repo — and must never move;
// - the npm slugify (4 since wave 2e) only proposes a slug for something
//   new, so its output may change: a bump moves the `PROPOSED_BY_V4` pins
//   below and nothing else.
//
// These are real names from the recipe content (2026-12-19) with the slug
// each is stored under. `test/slugIdentity.test.ts` swaps the generator for
// a different one and shows that existing content still resolves.

import { describe, expect, it } from "vitest";

import {
  keepOrProposeSlug,
  proposeSlug,
} from "@discontent/cms/util/proposeSlug";
import { slugCandidates } from "@discontent/cms/util/slugCandidates";
import { slugKey } from "@discontent/cms/util/slugKey";
import createDefaultSlug from "recipe-website-common/controller/createSlug";
import { groupSlugFromName } from "recipe-website-common/controller/createGroupSlug";
import tagSlug from "recipe-website-common/controller/tagSlug";
import { termSlug } from "@discontent/cms/taxonomies/slug";

/**
 * [name, the slug the recipe is stored under, what slugify 4 proposes for
 * the name today] — the two real recipes slugify 4 would name differently.
 */
const MOVED_BY_V4: [string, string, string][] = [
  [
    "Æbleskiver (Danish Pancake Balls)",
    "a-ebleskiver-danish-pancake-balls",
    "aebleskiver-danish-pancake-balls",
  ],
  [
    "Japanese Croquettes (Mom‘s Korokke)",
    "japanese-croquettes-mom-s-korokke",
    "japanese-croquettes-moms-korokke",
  ],
];

/** [name, stored slug] — accents, apostrophes, ampersands, other scripts. */
const RECIPES: [string, string][] = [
  ["15-Minute Ground Beef & Broccoli", "15-minute-ground-beef-and-broccoli"],
  ["Alton Brown's Eggnog", "alton-browns-eggnog"],
  ["Bacon-Wrapped Jalapeño Poppers", "bacon-wrapped-jalapeno-poppers"],
  ["BA’s Best Breakfast Sausage", "bas-best-breakfast-sausage"],
  ["Chocolate “Mushroom” Buns", "chocolate-mushroom-buns"],
  ["Chocolate Pâte Sucrée Recipe", "chocolate-pate-sucree-recipe"],
  ["Çilbir (Turkish Eggs)", "cilbir-turkish-eggs"],
  ["Crème fraîche ice cream", "creme-fraiche-ice-cream"],
  ["Croquetas de Jamón | Ham Croquettes", "croquetas-de-jamon-ham-croquettes"],
  ["Dark 'n' Stormy (Imbibe)", "dark-n-stormy-imbibe"],
  ["Everyone’s Favorite Gado-Gado", "everyones-favorite-gado-gado"],
  ["Hiroshima Okonomiyaki 広島風お好み焼き", "hiroshima-okonomiyaki"],
  ["Jack-o'-Lantern Stuffed Peppers", "jack-o-lantern-stuffed-peppers"],
  [
    "Making The McDonald’s McGriddle At Home | But Better",
    "making-the-mc-donalds-mc-griddle-at-home-but-better",
  ],
  ["Night Moves' Anadama", "night-moves-anadama"],
  ["Nutella Dessert Takoyaki デザートたこ焼き", "nutella-dessert-takoyaki"],
  ["Pouding Chômeur (Vivaldi)", "pouding-chomeur-vivaldi"],
  [
    "10-Minute Turkish White Bean Salad (Piyaz)",
    "10-minute-turkish-white-bean-salad-piyaz",
  ],
];

/** [text, its key] — things that read as tags, terms or group names. */
const LABELS: [string, string][] = [
  ["A Sassy Spoon®", "a-sassy-spoon"],
  ["TidyMom®", "tidy-mom"],
  ["½ cup jam", "cup-jam"],
  ["1½ tsp cinnamon", "1-tsp-cinnamon"],
  ["Half & Half", "half-and-half"],
  ["speed & effort", "speed-and-effort"],
  ["main ingredient", "main-ingredient"],
  ["New England", "new-england"],
  ["Christmas Cookies", "christmas-cookies"],
];

/** [text, what slugify 4 proposes] — where it differs from the key. */
const PROPOSED_BY_V4: [string, string][] = [
  ["A Sassy Spoon®", "a-sassy-spoon-r"],
  ["TidyMom®", "tidy-mom-r"],
  ["½ cup jam", "1-2-cup-jam"],
  ["1½ tsp cinnamon", "11-2-tsp-cinnamon"],
];

describe("stored slugs of real names stay put", () => {
  it.each([...MOVED_BY_V4.map(([n, s]) => [n, s]), ...RECIPES])(
    "recipe %j is stored as %s",
    (name, slug) => {
      /* Its frozen key is the stored slug: a lookup by name finds it. */
      expect(slugKey(name)).toBe(slug);
      expect(slugCandidates(name)).toContain(slug);
      /* An update with the slug sent back, or none, keeps it verbatim. */
      expect(keepOrProposeSlug(slug, slug)).toBe(slug);
      expect(keepOrProposeSlug("", slug)).toBe(slug);
      expect(proposeSlug(slug)).toBe(slug);
    },
  );

  it.each(RECIPES)("slugify 4 proposes %j as %s too", (name, slug) => {
    expect(createDefaultSlug({ name })).toBe(slug);
  });

  it.each(MOVED_BY_V4)(
    "slugify 4 proposes %j differently (stored %s, proposed %s)",
    (name, stored, proposed) => {
      expect(createDefaultSlug({ name })).toBe(proposed);
      expect(proposed).not.toBe(stored);
      expect(slugCandidates(name)).toEqual([proposed, stored]);
    },
  );
});

describe("keys of labels never move", () => {
  it.each(LABELS)("label %j → %s", (text, slug) => {
    expect(tagSlug(text)).toBe(slug);
    expect(termSlug(text)).toBe(slug);
    /* A key used as a label maps to itself. */
    expect(tagSlug(slug)).toBe(slug);
  });

  it.each(LABELS)("a new group named %j is proposed", (text, slug) => {
    const proposed = Object.fromEntries(PROPOSED_BY_V4)[text] ?? slug;
    expect(groupSlugFromName(text)).toBe(proposed);
  });
});
