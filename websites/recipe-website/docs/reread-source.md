# Re-reading a recipe's page

Some sites publish recipe data with only part of the recipe: the ingredients
and no steps, or the base and none of the toppings. An import used to trust any
data that had ingredients or steps, so the rest was lost without a word.

## What an import does now

`applyLlm` (`editor/controller/llm/importWithLlm.ts`) is the one place every
page import goes through. When a page's data has one half and not the other:

1. **Code reads the page's own list** (`common/util/pageBody.ts`), whatever
   the AI setting: a recipe card or microdata first, else the list under a
   heading that says "Instructions", "Method", "Ingredients"… and nothing else.
2. **Else the model reads the page** (Auto). Only the missing half is taken
   from it, and steps are held to the page's text as ingredient lines are.
3. **Else it says so**: "No steps found: …" in the import's warnings. A pasted
   batch of links holds that page for the person instead of saving it.

Code takes a list only when it is sure. Loose paragraphs, a list of links, a
list of amounts under "Preparation", or two different lists under two such
headings all go to the model. Add a rule there only with a page in
`test/pageBody.test.ts` that needs it, and make the page up: this repository is
public.

A list the page shows that goes clearly past its data's (three lines or more
whose words are nowhere in the data's) is said as well. It is taken unasked only
when the data also lacked the other half. Otherwise the import keeps the data's
list and "Re-read the page" offers the longer one. The same list in cups and in
grams is not longer.

## "Re-read the page"

On the edit page, beside "Fill gaps from the source". It is the same `fill` job
with `reread`: no estimates, no step uses.

- **An empty field** is filled and marked, as a fill does.
- **A field with something in it** is never changed. Where the page says
  something else, the two are shown with "Use the page's" beside them, and
  "Put mine back" after. An edit made in between is kept.
- **The name, tags and picture** are not compared
  (`editor/controller/curation/sourceCompare.ts`).
- A step both have word for word keeps what it uses.
- **"Read it again with AI"** has the model read the whole page over its data,
  for a page that shows more than code found.

Nothing is stored until Save.

## Finding the others

A recipe with a source link and no steps says so on its page, to its owner.
`pnpm recipes health` lists every recipe with only half its text
(`halfRecipes` in `--json`), with a source link or without.
