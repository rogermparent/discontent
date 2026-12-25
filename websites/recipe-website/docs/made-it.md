# Made it — the cooked log (71f)

Phase 71f of epic 71. Mark a dish as cooked, with a note for next time. The
planner does not read it yet: that is a later phase, because it touches the
curator.

## What it does

- **On the recipe page, signed in:** a "Made it" button under the recipe's
  facts. It opens a small form with the day (today) and an optional note. Once
  there is an entry, the page says "Made 3 times, last on Dec 12, 2026" and
  shows the newest note as "Next time: …", where it is read before starting.
  "All 3 times" lists every entry with Edit, and Edit has Remove.
- **In the cook view:** the same button once the last step is done, and always
  at the end of "All steps".
- **Away from the editor:** a kept copy of a page shows the log as it was. "Made
  it" is kept on the device and logged once the editor answers
  ([away-changes.md](away-changes.md)); changing an entry needs the editor.

## Where it is kept

`<content>/cooked/<ulid>.json`, one file per cooking:
`{ "recipe": "<slug>", "name": "…", "date": "YYYY-MM-DD", "note": "…" }`.

- **Not a content type.** No index, no registry entry, no `indexVersion`
  change, no reindex. `cooked` is one of `UNINDEXED_DIRECTORIES`, so entries
  synced between the workstation and the Pi cost neither a rebuild. (A machine
  on code from before this reindexes once per synced entry, harmlessly.)
- **One file each**, so two machines logging at once never conflict in git.
- **One commit per write**, under the write lock: "Made it: Pie (2026-12-12)".
- **A rename** rewrites the entries in its own commit (`followRecipeRename`,
  beside the shopping lists'). An entry synced in later under the old name is
  still found through the recipe's `formerSlugs`.
- **A delete keeps the entries**: the dish was still cooked. A later recipe at
  the same slug shows them.
- **Never public.** Only the signed-in page reads the log. The static export
  has no reader; `test/exportInventoryGuard.test.ts` fails if one appears.

## Code

- `editor/controller/curation/cooked.ts`: reads and writes. `readCookedLog` is
  the whole log, newest first: what the planner would read.
- `editor/controller/actions/cooked.ts`: the page's server actions.
- `editor/src/cooked/MadeIt.tsx`: the button, form and list, handed to
  `RecipeView` as `cookedLog` and `afterCooking`. The export passes neither.
- `editor/controller/curation/cookedOnce.ts`: a dish logged under the device's own
  id, once however often it is sent.
- `common/util/cookedEntry.ts`: the entry's type and words.

## Not done

- The planner skipping what was just eaten.
- A page of everything cooked, and marking a dish made from a meal plan.
- The CLI, the HTTP API and the MCP tools: no seat reads or writes the log.

## Roger to confirm

- m01 the day is asked, today by default, so a dish logged the next morning is
  right.
- m02 the newest note stays up until a newer one replaces it, however many
  times the dish was made since.
- m03 the button is in the cook view only after the last step.
