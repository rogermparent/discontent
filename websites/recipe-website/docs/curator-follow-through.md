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
slug it was really saved with, whatever name the person gave it.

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
