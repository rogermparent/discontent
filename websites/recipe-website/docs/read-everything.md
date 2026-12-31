# Read everything

Roger, 2026-12-30: "There are too many buttons to hit accept on to make ai
changes, especially confirming groups. I want one ai page read to attempt to
enrich everything it can and offer diffs for each part."

"Read everything", first on the edit page and after an import that filled one
recipe, starts one `read-all` job over the recipe **as the form holds it**
(`controller/readAll.ts`). Its answer opens as one review
(`new-recipe/ReadAllReview.tsx`): a before and after for each part, a tick to
leave a part out, and "Accept all 8 and save". Two presses, where the separate
actions took one Accept a field, a step and an ingredient, then Save.

## What one read covers

In this order, each over what the ones before it found:

| Part                          | Read by                                         |
| ----------------------------- | ----------------------------------------------- |
| The page's own words          | the importer, for the fields that are empty     |
| Times and yield               | the model, for what is empty still              |
| Groups, ingredients and steps | the page's card, else the steps, else the model |
| What each step uses           | the model                                       |
| [Prep groups](prep-groups.md) | the model, with what each step uses             |
| Grams                         | the gram table, then the model for the rest     |
| Nutrition                     | the model, for what the table lacks             |
| Tags                          | code, from the page's words and the recipe      |

The calls, and the checks on their answers, are the separate actions' own. The
model is the one in Settings › Tools › "AI model for other tasks".

**One part failing leaves the others.** It is listed under "Not read this time"
with why. Only Cancel ends the read.

## The review

`controller/curation/readAllReview.ts` works it out, pure and in the browser:

- **Over the form as it is now**, when the review opens and again at the accept,
  never over what the read saw. An empty field is filled only while it is empty,
  a line is weighed only where it says the same words, a step is given its uses
  and prep groups only while it reads the same. So nothing typed since is
  written over.
- **Everything that adds starts ticked.** What would replace the recipe's own
  words (the page says something else) or take a tag off starts left out, under
  "Changes to what you have".
- **Each part says where it came from**: "From the page", "Worked out" (code and
  your own tables) or "AI guess".
- **Groups are one part**, ingredients and steps together, and so are the prep
  groups of every step. A step with a prep group of its own is given none.
- Nutrition goes in your nutrition values, not in the recipe, so it is kept
  before the save, and a failure there keeps the review open.

**Nothing is saved before the accept.** "Edit them first" puts the parts in the
form instead, each field marked with its Undo in "Edit with AI". The save is the
form's own: whatever holds Save (grams waiting to be kept, a recipe changed
elsewhere) still holds it.

**It waits for you.** While somebody types, the review stays behind "Review 8
parts". On the edit page the job is in the address (`?read=<job>`), so a reload
or "Open in the form" on `/jobs` brings the review back.

## The old buttons

Fill gaps, Re-read the page, Suggest step uses, Add groups and Get ready to cook
are folded under "One part at a time", unchanged. "Edit with AI", Add grams, Add
nutrition and "Look for alternatives" stand where they did. With no model set up
there is no "Read everything", and nothing is folded.

## Not covered

- Alternatives ("Then make one of these"): asked for in Steps, as before.
- Grams pasted from a metric version of the recipe.
- Another of the page's pictures than its first.
- Recipes that have already been saved, many at a time: it reads one recipe.
