# Who can't eat what

A guest avoids something; the recipe's words are read for it. This is the reader
and its word list. Nothing on a page uses them yet.

**Someone could be made ill by a word this doesn't know.** So it never says a
dish is safe, and no page built on it may.

- `common/util/avoidWords.ts`: the list, for milk, egg, wheat or gluten,
  peanuts, tree nuts, soy, sesame, fish, shellfish, meat, pork and alcohol.
  `avoid-word-list.md` is the same list laid out to be read.
- `common/util/avoid.ts`: `readAvoid(recipe, keys)`, and the words to show.

## Three answers

- **Names it:** an ingredient line says it, or a listed word that is always made
  with it. The line is given, so a person can judge.
- **Check:** it can't tell. Pesto usually has nuts, a sauce has a label, "butter
  or oil" depends on the cook, "gluten-free flour" on the packet, and something
  only a step or the dish's name mentions may be real.
- **Found nothing:** none of the words are on the list. Not "safe", not "free
  of", not a green tick.

`AVOID_CAVEAT` goes beside every answer, whole. `common/components/AvoidAnswer/`
draws both, and it is the one way a page may show an answer: a test fails when a
page or component reads `avoid.ts` without it.

## What a page must do

- Show it with `<AvoidAnswer readings={…} />`, so the caveat stands with the
  answers, not behind a tap.
- Give "check" the same weight as "names it". Never count dishes as fine for
  someone, and give "found nothing" no colour or tick of its own.
- Hand it the recipe as it will be cooked (`recipeOnPath`), and the recipes its
  lines link to (`linked`); one it isn't given is one to check.
- Keep guests' names and what they avoid in this browser, never on the public
  site.

## What it does not read

A recipe's notes and description, a packet's "may contain", what was cooked in
the pan before, and any brand or dish the list hasn't heard of. Mustard, celery,
lupin, sulphites and honey aren't on the list at all.

## The list

It started from the allergy lists of
[FARE](https://www.foodallergy.org/resources/tips-avoiding-your-allergens) and
the
[Minnesota Department of Agriculture](https://www.mda.state.mn.us/food-feed/food-ingredients-may-cause-allergies),
the Celiac Disease Foundation's
[sources of gluten](https://celiac.org/gluten-free-living/what-is-gluten/sources-of-gluten/)
and the FDA's allergen guidance of January 2025, which took coconut and some
others off the tree nuts; those are "check" here, since some people still avoid
them. Then it was tried on the ingredient lines of 1,093 real recipes, and every
word that no list had caught was looked through by eye.

- When in doubt, a word goes under "check", never under "something else".
- The longest phrase wins, so "coconut milk" isn't milk but "coconut milk powder"
  is one to check: many have some in them.
- A word nobody listed is still flagged when a listed one is inside it
  ("shrimpburger"), or, in an ingredient line, when it is a letter away
  ("wallnut").
- A brand it doesn't know ("Annie's shapes", "Wonderpuff®") is one to check,
  whatever is avoided. It knows a brand by its 's or its trade mark; one written
  plainly ("Goya", "Takis") still goes by unseen.
- On 25 December a review found M&M's, Nutella, Reese's, gemelli, shells, somen,
  "pinenuts", sea bream, ahi, chashu, coppa and speck missing. They went in with
  the rest of their kinds: candy bars, pasta shapes, noodles and dumplings, cured
  pork, sushi fish, beers and bottles by brand.
- No phrase under "check" may hide a word that names it: "clam chowder" would
  keep "clam" from being named. A test looks for that.
- "Check" is common by design: about four in ten of those recipes for peanuts or
  sesame, since bread, sauces and chocolate all have labels to read.

## Left

- The guests and the check on the plan page (`GroupDetailPage/GuestCheck.tsx`).
- A person who cooks for allergies reading the list through, once.
- "No dairy" as a search filter, worded as "names no dairy".
