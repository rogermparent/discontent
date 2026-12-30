# Comparing every version of a dish

"I'd like an AI operation that compares different records, like comparing all
millionaire shortbread recipes we have and highlighting the differences"
(Roger, 2026-12-30). `/curator` › **Compare recipes**, from two recipes to 24.
It only reads: no tool is called, nothing is held, nothing is written.

## Two runs

1. **Find the set** (`runFind` in `editor/controller/agent/intents/compare.ts`).
   The page shows each recipe with why it is there, ticked or not; the person
   drops and adds any (`CompareSet` in `src/curator/CompareCards.tsx`).
2. **Compare it** (`runCompared`): "Compare these N" starts a run of its own
   with the slugs (`compare` on `POST /api/agent`, `recipes agent --compare
a,b,c`), so Back is the set.

An ask that names its recipes one by one ("the pernil and the pulled pork") goes
straight to the second. So do recipes picked by hand, once checked:
`/curator?job=compare&r=a,b` (`compareSetLink.ts`) is where `/search`'s Select,
`/compare`'s "Explain the differences" and a result's "Change the set" lead.

## Finding (`common/util/compareFind.ts`)

- By name: every word asked for is in it ("Millionaire's" is "millionaire"), or
  it has the tag. Ticked without asking anyone.
- By the dish's other names, which a model is asked for ("caramel slice").
- By what it is made of: nearly the ingredients of the ones found by name, rare
  ones counting most.

The last two go to the curator's judge. "No" leaves one unticked with the
reason, or out when only its ingredients put it there. With no answer from the
model, what the names say stands.

## Comparing: what is code and what is the model's

**Code** does every amount, ratio, time, temperature, pan and step
(`compareSet.ts`, `compareSetSide.ts`, `compareMoves.ts`), over the engine's
sheet (`packages/cms/compare/`, which knows no recipes):

- Each recipe is brought to the middle one's size: the same batch weight where
  at least 70% of each one's measured lines can be weighed, or the same flour,
  pan, servings, or as written. The reader changes it on the page, where it is
  worked out again with no server.
- "Usual" is what more than half of them have. A difference is 14% or more.
- The odd one out is the furthest from the usual by share of weight, when it is
  plainly further than the next. Often there is none, and none is named.
- A missing amount is "no amount given", never guessed; a line that couldn't be
  weighed is named under the amounts.

**The model** is given those differences with each recipe's own lines, and says
what they mean, a few recipes at a time (4 on a local model, 8 on Claude, and
never more than about half the context). It names the lines each sentence rests
on, and `checkClaim` drops a sentence with none, a number that is in neither the
lines nor the differences, or a "twice" or "the only one" the code didn't find.
What was dropped is in the run's log (`compare.check`). When the model can't
answer, the page says so and the code's comparison stands.

The run stays on the model it was asked of. A local run sends nothing anywhere.

## The links

Every difference and quoted line links to the recipe's own line: steps have had
`#step-4`; ingredient lines have `#ingredient-3` now (`ingredientId`, counted
with headings, as stored). `ArrivedAtLine` marks the line a link led to until
the next touch, since `:target` isn't set by a link followed inside the app.

## Another kind of record

Give the engine a `Sheet` and its lines: `compareSet.ts`'s `setSheet` and
`compare.ts`'s `explainRecord` are all that is recipes' own there. None but
recipes is built.

## Checks

`test/compareSheet.test.ts` (the engine, on bicycles), `compareSet.test.ts`,
`curatorCompare.test.ts` (whole runs on a stand-in model),
`curatorCompareCards.test.tsx`, `playwright/tests/curator-compare.spec.ts`, and
case `cs` in `curator-cases.json`. All on made-up recipes
(`test/support/shortbreads.ts`) but the case, which runs on the real ones.
