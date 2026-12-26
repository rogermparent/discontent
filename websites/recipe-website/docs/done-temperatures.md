# When it is done, inside

> **Durable doc**: the USDA's inside temperatures on the step that cooks the
> meat, where each number comes from, and when nothing is said.

On the step that finishes cooking a piece of meat, poultry or fish, a recipe
can say "USDA says 165°F inside for chicken thighs." A whole cut's note has its
rest too, since that is part of the USDA's number.

**Not on the page yet.** The table, the matching and the note itself are here
and tested; the recipe page and the cook view don't show them. What is left:

1. `Body.tsx`: `doneWhen(ingredients, instructions)` beside `stepUses`, on the
   server, passed the same way (entry → step).
2. `Instructions/index.tsx` and `FocusView/index.tsx`: `<DoneWhen done={…} />`
   under a step's "Uses".

## The numbers

| Food                                              | Inside       | Rest      |
| ------------------------------------------------- | ------------ | --------- |
| Turkey, chicken and duck: whole, pieces or ground | 165°F (74°C) |           |
| Ground beef, pork, veal and lamb                  | 160°F (71°C) |           |
| Beef, pork, veal and lamb steaks, roasts, chops   | 145°F (63°C) | 3 minutes |
| Fish                                              | 145°F (63°C) |           |

From "USDA Recommended Safe Minimum Internal Temperatures", page 22 of the
USDA's _Food Safety: A Need-to-Know Guide for Those at Risk_, slightly revised
March 2025
([PDF](https://www.fsis.usda.gov/sites/default/files/media_file/2021-04/at-risk-booklet.pdf),
read 2026-12-25). Its _Kitchen Companion_, page 19, has the same numbers and the
Celsius. To change a number, change `USDA_TEMPS` and its test together, with the
page it came from.

## Ground or whole

Ground meat has the higher number, so when a line could be either it gets that
one.

- "Ground", "minced" and "mince" count anywhere in the line: "1 lb pork,
  ground", "1 lb beef (ground)". A seasoning's own don't: "freshly ground black
  pepper", "minced garlic".
- Burgers, patties, sliders, meatballs, meatloaf and kofta are ground meat. The
  USDA's "Ground Beef and Food Safety" page (updated 6 February 2025, read
  2026-12-25) gives meat loaf, meatballs and hamburgers the same 160°F.
- So is a cut that a step grinds, or shapes into any of those.

## The words

- Always "USDA says", never that a dish or a temperature is safe. This quotes a
  chart; it doesn't judge a dinner.
- The recipe's own number stays as written. Lower than the USDA's, both are
  given: "This recipe says 130°F for the ribeye steaks. USDA says 145°F inside,
  then 3 minutes' rest."
- As high as the USDA's or higher, nothing is added. A 145°F cut in a recipe
  that never rests it still gets the note.
- A recipe that writes Celsius is answered in Celsius.
- A number the meat climbs to off the heat ("it will rise to 165°F") is the one
  that counts.

## Which step

The last one that finishes it: a step with an inside temperature first, then
one that says it is cooked through, no longer pink or flaking, then one that
heats it for a time. "Simmer the sauce" and "toast the buns" are other food.
With two meats in a recipe, only a step that names one counts for it.

## When nothing is said

Better no note than a wrong one:

- stock, canned, smoked, cooked and rotisserie meat, ham and sausages;
- pieces too small for a thermometer: strips, cubes, chopped meat, kebabs,
  crumbled mince;
- cuts cooked until they fall apart, which are far past the number;
- sous vide, where time counts as much as heat;
- shellfish, game and bison: the chart gives no number for them;
- a dish whose steps don't say which one cooks it.

## Code

- `common/util/doneTemps.ts`: the table, the matching, the words. Pure.
- `common/components/View/DoneWhen.tsx`: the note.
- `test/doneTemps.test.ts`, `test/doneWhen.test.tsx`.
