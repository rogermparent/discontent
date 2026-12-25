# Earlier versions of a recipe

> **Durable doc**: `/recipe/<slug>/history`, what it lists, and what going back
> to a version writes.

Every save is a commit in the content repository. The page lists the ones that
changed this recipe, newest first, each with what it changed as before and
after. "Go back to this" opens that version beside the recipe as it is now:
each part that differs has a tick, and one button puts the ticked parts back.
The link is on the edit page, shown only when the recipe has saved versions.

- **Reading** (`editor/controller/recipeHistory.ts`): the data file at each
  commit, in one `git cat-file --batch`. It follows the recipe through its
  renames (its former slugs, else the move git sees) and past an import saved
  over it. It stops at another recipe that had the address before. The page
  reads the newest 300 commits and shows 30 until asked for the rest.
- **What differs** uses the edit form's fields (`RECIPE_MERGE_FIELDS`), plus
  the photo, the video and anything the form doesn't know. A commit that
  changed nothing a person would see is left out. Tags are compared as today's
  terms, so the move to tag slugs is no change.
- **Putting back** is a new save through the engine, never a git restore: a
  part can go back alone, the working tree needn't be clean, and nothing is
  rebuilt. The commit reads "Put back recipe: <slug> (<parts> from <commit>)".
- **Never over a newer change**: the write carries the version the page
  compared with (`expectVersion`). If the recipe was saved since, nothing is
  written and the page offers to compare again.
- **What never goes back**: the address and the former slugs. The page's
  nutrition label and its "has a video" note go with the source, since they
  belong to that page.
- **Photos** come back from the repository's own copy. One that git-annex
  keeps elsewhere can't, and its tick is off with the reason.

Plans have no such page yet.
