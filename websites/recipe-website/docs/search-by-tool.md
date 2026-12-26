# Search by tool

`/search` finds recipes by what they are made with, and by what they can be
made without.

- **In plain words:** "slow cooker", "slow cooker chili", "soup in the instant
  pot", "cookies no mixer", "without a food processor", "no mixer or blender".
  The words become a chip under the field. Quotes keep them words:
  `"slow cooker"` searches names, tags, ingredients and descriptions as before.
- **As a filter:** `tool:blender`, `-tool:mixer`, with suggestions as you type.
- **In the Narrow column:** a Tools group, most used first.

"Oven", "grill" and "smoker" alone stay words, since "grill" is usually on its
way to "grilled"; "no oven", "on the grill" and `tool:grill` work.

## Where it lives

- `common/util/kitchenTools.ts`: the tools, their names, and the reading of a
  query's plain words. Browser-safe and small. Add a tool or a name here.
- `common/util/recipeTools.ts`: which tools a recipe uses. It runs when the
  index is built (`recipeIndexValue` in `recipeContentConfig.ts`), never in a
  browser.
- `common/components/SearchForm/queryLanguage.ts`: the `tool:` field. The plain
  words are turned into `tool:` tokens in `tokenize`, so chips, removing a term
  and a typo's correction treat them as one term.

The index value carries `tools`, a list of ids: `["mixer?", "oven"]`. The recipe
`indexVersion` went to "5", so each editor rebuilds its index once at its next
start. The steps themselves are still only fetched by "Also look in steps and
notes".

## Needed, or only used

`mixer` means the recipe needs one. `mixer?` means it uses one but says how to
do without: "by hand or mixer", "if you don't have a mixer, whisk it", one of
several methods, or only a note or the description. `tool:mixer` finds both; "no mixer" leaves out
only the first. When a step gives no other way, the tool counts as needed: a
recipe wrongly offered to someone with no mixer is worse than one missed.

A stand mixer is a mixer and an immersion blender is a blender (`of`), so "no
mixer" covers every kind, and "a stand mixer or a hand mixer" still needs one.

Traps:

- A recipe with no steps names no tools, so "no mixer" keeps it.
- "Bake" counts as an oven and "beat on medium speed" as a mixer. "Blend"
  alone counts as nothing, except in a drink whose method is Blended.
- An "or" in a sentence is often no other way ("or until golden", "a 9x13 or
  loaf pan"); `NO_OTHER_WAY` and the oven's own rule are for those.
- In a drink, "mixer" is the tonic.
- Fixture indexes don't rebuild themselves: only `linked-recipes` carries
  `tools` (`scripts/build-fixture-indexes.ts` rebuilds them all).

## The curator

`recipe_search` and `recipes search` narrow by a typed `tool:` but leave plain
words as words (`plainTools: false`), so its searches answer as they did.

"What can I make?" reads plain words as tools everywhere, since it scopes as the
page does: `makeable` and Ask read `tools` through `readMakeCorpus`.

## Groups

A tool in plain words filters recipes, and "slow cooker" still finds a
collection or plan called that: `groupMatch.ts` matches the words as typed.
