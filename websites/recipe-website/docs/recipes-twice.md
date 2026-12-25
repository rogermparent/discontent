# Recipes you have twice

> **Durable doc**: `/duplicates`, where two copies of a recipe are found and
> folded into one: what makes a pair, what a fold moves, and how Undo works.

Signed in only. Open it from ⌘K ("Recipes you have twice"). For a pair the list
doesn't find, press "Same recipe?" with two recipes picked in Search's Select,
or with two side by side on `/compare`.

Every fold is a person's press, one pair at a time. No tool of the curator's,
the CLI's or MCP's folds anything, on purpose: the same name is no proof (of
four same-named pairs once checked by hand, three were different dishes).

## What makes a pair

`common/util/recipeTwins.ts`, pure, no model asked:

- the same source page, when the ingredients or the names agree too (one page
  can hold several recipes);
- names that read as one dish (`closeDishName`);
- the same ingredients in the same amounts under another name, six foods or
  more.

Listed surest first: "Almost surely the same" (80% of the foods or lines),
"Worth a look", "Only the name is alike". A recipe that is an ingredient of the
other is never a pair, and can't be folded.

"Not the same" is one small file per pair in `<content>/two-recipes/`. No index
reads it (`UNINDEXED_DIRECTORIES`), and it holds through renames and folds,
because its slugs are read through the recipes' former slugs.

## What a fold does

`editor/controller/curation/recipeFold.ts`, over the engine's `foldContent`:
one write lock, one commit.

- **The kept recipe** stays as it is. It can take over what it lacks, each a
  tick (`recipeFoldTakes.ts`): photo, description, servings, times, drink spec,
  video, source, tags, notes, and the other's link as a note. Servings, times
  and source start ticked only when the ingredients agree.
- **What follows** is what follows a rename: links in recipes, plans, tags and
  features, plan rows, pinned recipes, shopping items, the Made it log.
- **Addresses**: the folded recipe's slug and its own former ones become the
  kept one's `formerSlugs`, so old links redirect, on the public site too. A
  device's saved bookmark follows the same way (`bookmarkRefresh.ts`).
- **Doubles**: a collection's bare second row, a tag's second pin and the
  homepage's second card go. A meal plan keeps both rows, and the page says so.
- **Amounts**: a plan keeps its number of batches. When the two make different
  amounts, the page names the plans to check.

The press carries the version of both recipes the page showed. If either has
changed since, nothing is folded.

## Undo

The page lists the folds that still stand, from the content repository's
history (`Fold recipe: <folded> into <kept>`), so one made on another machine
can be undone here.

It is not `git revert`, which gives up as a whole when any one file has moved
on, and a shopping line ticked off since is enough for that. Each file is taken
by itself:

- not changed since the fold: put back exactly;
- changed since: only the fold is taken out, field by field and a plan's rows
  one by one (`takeBack.ts`), and later edits stay;
- the same row or field changed since: left as it is, and named on the page;
- renamed since (a plan, a tag, the kept recipe): found under the name it has
  now (`recipeFoldPlaces.ts`), its photos too, and the fold taken out there;
- deleted since: left deleted;
- the kept recipe folded into a third since: that one gives the address back and
  is named on the page, since what the kept one took over went along with it.

The folded recipe always comes back whole, and the kept one gives its address
back whatever it has become. A folded recipe whose address is in use again
can't be undone. The indexes are rebuilt afterwards, as after a revert.

Without Git there is no Undo, so there is no fold either.
