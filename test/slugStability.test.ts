// Slugs are identities: a recipe's file, its URL, every group item and link
// that names it, and a tag's `/tags/<slug>` page. A slugify upgrade that
// slugs the same name differently makes a re-import miss its duplicate, a
// typed dish miss its plan row, and a tag page move. These are real names
// from the recipe content (2026-12-19) with the slug each is stored under,
// so a bump that changes any of them fails here first.
//
// `@sindresorhus/slugify` 4 slugs `MOVED_BY_V4` and the first four `LABELS`
// differently (a capital ligature no longer splits its word, a left single
// quote is an apostrophe, `®` becomes `r`, a vulgar fraction becomes digits),
// so it stayed on 3 in dependency wave 2a.

import { describe, expect, it } from "vitest";

import createDefaultSlug from "recipe-website-common/controller/createSlug";
import { groupSlugFromName } from "recipe-website-common/controller/createGroupSlug";
import tagSlug from "recipe-website-common/controller/tagSlug";
import { termSlug } from "@discontent/cms/taxonomies/slug";

/** [name, the slug the recipe is stored under] — where slugify 4 differs. */
const MOVED_BY_V4: [string, string][] = [
  ["Æbleskiver (Danish Pancake Balls)", "a-ebleskiver-danish-pancake-balls"],
  ["Japanese Croquettes (Mom‘s Korokke)", "japanese-croquettes-mom-s-korokke"],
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

/** [text, slug] — things that read as tags, terms or group names. */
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

describe("slugs of real names stay put", () => {
  it.each([...MOVED_BY_V4, ...RECIPES])("recipe %j → %s", (name, slug) => {
    expect(createDefaultSlug({ name })).toBe(slug);
    /* An update re-slugs the stored slug: it must be a fixed point. */
    expect(createDefaultSlug({ name: slug })).toBe(slug);
  });

  it.each(LABELS)("label %j → %s", (text, slug) => {
    expect(tagSlug(text)).toBe(slug);
    expect(termSlug(text)).toBe(slug);
    expect(groupSlugFromName(text)).toBe(slug);
  });
});
