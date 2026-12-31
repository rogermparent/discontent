# The curator, after the plan is made

What happens to what the curator found or planned, once you have it: onto the
shopping list, a second try where a pick fell out, a plan that starts from
what's on hand, and a count of what you kept.

## Put it on my shopping list

**On the card.** A saved plan (new, or put in place of another) has a "Put it
on my shopping list" button. It goes once the plan is on a list, from there or
from the plan's own page (`plansOnLists`), because a second add would put every
line on twice. An add this run holds counts too (`withPlansOf`).

**As an ask.** "Plan three dinners and put them on my list" is two parts
(`listRefTail`); a later line, or a follow-up to the run, says the same. What
"them" is comes from code (`intents/before.ts`), in this order: the plan just
made, or else the recipes just found. A search that only held imports gives
nothing yet, a removal gives nothing at all, and more than eight recipes is
asked about instead of added.

**An add that waits.** The plan is held, not saved, so the add is held beside
it with `held.afterPlan`: its Save is refused until the plan is saved ("Save
the plan “X” first"), Save all leaves it, and it then adds the plan under the
slug it was really saved with, whatever name the person gave it. The list is
looked at again then: a plan added from its own page meanwhile is not added
twice, and the card says so.

**Replacing a list.** "Replace my shopping list with the pernil's ingredients"
(or "start my list over with …", "clear my list and put … on it") shows the
list Before and After, each row marked Same, Amount, Gone or New, and offers
**Replace**, **Save as a new list** and **Skip**. It is 56c's plan replace for
a list:

- Two held writes, one change: `shopping_replace` and `shopping_list_new`. They
  are the curator's own (`tools/curatorOnly.ts`): no model is offered them, and
  they are not MCP tools, so the counts there stand.
- `shopping_replace` is one commit. It carries the ids the list had when the
  run read it (`expect`); a list changed since, a tick aside, is left alone and
  the card says so.
- A run that writes as it goes (the CLI without `--hold`) replaces nothing.
- An empty list has nothing to replace: it is an ordinary add.
- "Replace the eggs on my list with tofu" is one swap, not this. A list with
  a name must be called a shopping list in the ask ("my Easter shopping list"),
  since "my guest list" is none.

## Another dish in a near twin's place

Two pages of one dish under two names are caught twice: by name, as the pages
are read (the reads go on until enough fit), and by the judge, which names a
pick the `same` as an earlier one (63c). The judge comes last, so its twin used
to leave the run one short. Now the run looks for another dish in its place
(`lookAgain` in `intents/online.ts`):

- First the pages found and never read, then the next searches: at most
  `ONLINE_REPLACE_READS` (4) reads and `ONLINE_REPLACE_SEARCHES` (2) searches,
  whatever the number of twins, past the run's usual caps.
- It is an extra: when the run's limit or a full GPU stops it, the run goes on
  with the recipes it already had. Cancel still stops the run.
- What is found is judged beside the pages kept, in one more short call, so a
  replacement is never a second twin, and its card says what it meets. With
  nothing found there is no call.
- Only a page that surely fits takes the place: its own name names each thing
  the ask chose between ("burger, taco or bowl"), and the judge says it meets
  everything asked. Otherwise the run stays one short and says so, as it was
  before. The ship gate's case z13 is why: a chickpea pita could be held for a
  burger, taco or bowl.
- The card says "In place of “X”, the same dish as “Y”", the list of left-out
  pages names the replacement, and a run that looked and found none says so.
- Only a check names twins (no more pages than asked for). When there are more,
  the judge picks between them and leaves a twin out itself.

The cards also list the pages left out as not what was asked for (`offAsk`),
each with why, which only the answer's text said before.

## The kinds of dish an ask names

"4 lentil soups, stews or curries" is a choice between three kinds, and any one
will do. The search read the choice from the model's short name for the ask, and
qwen3.5:9b drops the comma and the "or" ("black bean or chickpea burger taco
bowl", all six runs of case z13 on 2026-12-29). With no choice left to read, a
bean side and a bake were held for a burger, taco or bowl.

- `askForms` (`intents/onlinePicks.ts`) reads the list from the ask's own words,
  and `withAskForms` puts it back in the subject. A list a dish only comes with
  ("soup with bread or rolls"), is for ("toppings for burgers or tacos") or is
  ruled out is no choice of dish. A follow-up is left alone: it may have dropped
  a kind on purpose.
- A page whose name ends on another kind is left out by code, as before. One
  whose name says none ("Mexican Black Beans", but also "Minestrone") doesn't
  count towards enough, and one short model call says which of the kinds it is,
  or none. It is asked only when there is such a page, and a page it says
  nothing of stays.
- An ask that names no kinds, or one the model read whole, runs as it did.

## Plans that use up what's on hand

"Plan 5 dinners that use up what's on hand", "a week from what I have", "plan
a dinner that uses up the spinach and half a cabbage". Nothing is weighed that
way unless the ask says so. No model reads any of it.

- **The words** (`common/util/planUseUp.ts`, `intents/useUpAsk.ts`) are read
  before the rest of the ask and taken out of it, so "the chicken" is never a
  dish to find by name. A list of foods ends where another wish starts ("… and
  fish twice"). "Use up the leftovers" is the planner's own leftovers.
- **Chips.** Each food named is its own must ("use up spinach"); the shelf is
  one nice-to-have ("use up what's on hand"). A must that nothing uses is a
  shortfall; the shelf's foods are only said.
- **The shelf** is `/make`'s list, read and never changed. What counts
  (`shelfFoods`): produce, meat and fish, dairy and bread first, then the
  freezer, tins, beans, pasta and rice at `KEEPS_WEIGHT`; at most 15. Staples,
  spices, sauces and bottles never count. How long a thing has been there isn't
  known, so nothing here says what is oldest.
- **The planner** takes each food as a quota of one dish that uses it, any meal,
  main or side (`PlanKindWish.food`), so a dish that uses two is worth two.
  Whether a recipe uses a food is `/make`'s own test, plus cuts ("chicken" is in
  chicken thighs).
- **The answer and the card** list each food with its dishes, then what was left:
  "Not used" is one this plan passed over, "No recipe of yours …" one none uses.
- A follow-up takes it too ("use up the cabbage as well"), and frees a kept
  dinner for a named food. A holiday's menu doesn't weigh it, and says so.
- With no model, the picker has the same choice (`AskSpec.useUp`). The ready ask
  "5 dinners that use up what I have" shows only with something on hand.

## How much of its work you kept

`/curator/history` opens with it: "You kept 30 of the 42 changes the curator
offered, changed 4 first and skipped 8", then each kind (new recipes, meal
plans, tags, ready to cook, shopping list, what's on hand, homepage), then
month by month.

- **What counts** (`controller/agent/trackRecord.ts`): a change saved as held is
  kept; one saved after some of a tagging was unticked, a plan was renamed, an
  import was given another slug, or "Save as new" was picked over Replace is
  changed; one turned down is skipped. What the curator imported on its own from
  a preferred site, and what failed to save, are said apart: no one judged them.
- **One change, one count.** Replace and its "Save as new", and the versions of
  a plan a follow-up made again, are one. What still waits counts nowhere.
- **Where**: `curator-record.json` in the jobs directory, never the content
  repo, so it outlives the runs it counted. It holds numbers and call ids, no
  names and no words of an ask. The first write starts from the runs still kept.
  A failure to write it is a warning and never fails a Save.
- **What it can't see**: a recipe edited or deleted after it was saved. Kept
  means saved as proposed.
