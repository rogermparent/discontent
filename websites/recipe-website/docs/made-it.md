# Made it — the cooked log (71f)

Phase 71f of epic 71. Mark a dish as cooked, with a note for next time. Since
72a a plan's ticks are in it, and the planner reads it. Since 72b a finished
plan asks how it went, and since 72c the log has a page of its own, with
photos.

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
  ([away-changes.md](away-changes.md)). `/made` opens too, without the cook's own
  photos, and an entry can be changed or removed there
  ([private-pages-away.md](private-pages-away.md)).

## On a meal plan (72a)

- **A tick is an entry.** Signed in, ticking a recipe made on a plan (Cook
  mode, or the run sheet) logs it for today, with the plan and the row
  (`plan`, `row` in the file). So the ticks are the same on every device. A
  dish logged the same day from its own page and ticked off is one entry.
- **Unticking** takes out the entry the tick made (`ticked` in the file). One
  you logged from the recipe's page, changed or left a note on stays in the
  log and only leaves the plan. It is about the dish on the row now: one the
  row held before a swap keeps its entry. "Start over" clears the plan's ticks
  and keeps the whole log.
- **Still in the browser only:** a sub-plan's own row, leftovers (eaten, not
  cooked), a guest's ticks, the export's, and "dough mixed". A tick the editor
  can't take (offline, busy) stays in the browser and the page says so. Ticks
  made before 72a stay where they are and aren't logged.
- **"Next time: …"** shows under each dish with a note, in Plan and Cook.

- **A deleted plan** lets go of its entries, which stay in the log, so a new
  plan at its address opens with nothing ticked. **A renamed plan** takes its
  entries with it, in the rename's own commit (`followPlanRename`), so neither
  does one made at its old address.

- **A save is whole or it isn't there.** An entry, its photo's two files, the
  plan's answers and the commit are one step (`commitCookedFiles`, on the
  engine's `saveFiles`): one that fails is put back at once, and one cut off
  by a crash is put back by the next save. So a "Made it" sent again from a
  phone never finds an entry that was written and not committed. Deleting a
  plan is one commit too, its features, ticks and answers with it, so
  `git_revert` brings all of it back.

## How did it go? (72b)

- **The questions** are on the plan's own page from the day after it was eaten,
  for 30 days, signed in: each dish **Again**, **Change** (too much, too
  little) or **Skip**, with a note. A holiday's plan has them open; any other
  plan offers them. "Not now" puts them off on that device, and **More › How
  did it go?** opens them at any time. The homepage asks too, for two weeks
  after a holiday with a plan.
- **When a plan is over:** its last day (whole days, day labels, the date set
  on it), else its holiday's, else the last day a dish was ticked off it.
- **The notes go in this log**, as the dish's "Next time: …", so the recipe's
  page and the next plan show them. A dish to make again or to change was
  made: a row not ticked off is logged by the save, on the day it was eaten,
  and the form says how many. One you logged that day from the recipe's page
  is that cooking: its note is kept, with the new one under it. A ticked dish answered so is your own entry
  from then on: unticking it later keeps it in the log.
- **The answers** are `<content>/cooked/plans/<plan>.json`:
  `{ "at": "YYYY-MM-DD", "dishes": [{ "row", "recipe", "answer", "amount"? }] }`,
  one file a plan and one commit a save, notes included. A recipe's rename
  rewrites them, a plan's moves them. A plan moved to another year is asked
  about again: its answers count only from its own last day (`planLastDay`),
  never from a tick's, since a plan with no date may have a dish ticked after
  the others were answered. A deleted plan's answers go with it; the notes
  stay in the log.
- **A form may be days old** (a tab left open, a draft, a second phone), so
  each dish is sent with what it was opened on (`was`), and the save is merged
  into what is stored now: a dish the form says nothing of, or didn't change,
  keeps what was saved since. Two different notes are both kept, the newer
  under the other; if they are too long for one, the save is refused and says
  which dish.
- **Never public.** A plan's rows and description are on the public site, so
  no answer or note is written on the plan.
- **The next plan** is `/group/new?from=<plan>&year=<year>`: the same rows with
  their labels, notes, picks and scales, less the dishes skipped (and their
  leftovers), too much at half the scale and too little at one and a half. It
  starts as many days from the holiday as this one did, and weekday labels are
  the new year's (`planInYear`): a plan from 23 December still has its
  Christmas dinner on the 25th. One dated more than two weeks away, or not at
  all, starts on the holiday. Nothing is saved until the form is.
  The homepage offers it beside "Start a 2027 plan" when the holiday has no
  plan that year, with what changes once the last one was looked back on.
- Answers not saved yet are kept in the browser (`look-back`, `app-state.md`).

## The kitchen diary (72c)

- **`/made`**, signed in only: the log a month at a time, newest first. How
  much was cooked, the month's own photos (six), then each dish with its day,
  how many times it had been made by then, and its note. Older and newer
  months are a press away. It opens from search (⌘K) and "Everything
  you've made" under a recipe's log.
- **A photo** goes with an entry wherever one is written or edited: the recipe
  page, the end of the cook view, and the pencil in the diary. A press opens
  it whole. A dish without one shows the recipe's own picture.
- **What is kept:** two WebP files in `<content>/cooked/photos/`, at most
  1600 px and a 320 px square, turned upright and encoded again, so the place
  and phone written in a photo are gone. The entry names it: `"photo":
"<ulid>.webp"`. A new photo is a new name. The files are written and deleted
  in the entry's commit; git's history keeps a deleted one, as it does a note.
- **Never public.** `/made/photo/<name>` answers only the signed-in cook, and
  a guest gets a 404. The photos never go through the site's image transforms:
  `transformed-images/` is on the public site. The public site's own suite
  (`playwright/export/private.spec.ts`) builds it from content that has a
  diary and reads every file for it.
- Unticking a dish off a plan keeps an entry with a photo, as one with a note.
- An editor from before this reads an entry with a photo but drops the photo
  if it rewrites that entry: update both machines together.

## The note becomes an edit

"Next time: Less salt" has **Change the recipe** under it: each line the note is
about, as it is now and as it would say, with a tick, two or three amounts to
pick from, and the words to type over. Nothing changes until Save.

- **Read in code, no model** (`common/util/noteChanges.ts`), when the page is
  drawn. A note is cut into wishes, and each is one of: less, more, half or
  double of a food, "too salty", an amount ("1/2 tsp salt is plenty"), minutes
  more or less, and the oven's heat. "Less" is a quarter less, "way less" half,
  "more" a quarter more, each to an amount a kitchen measures.
- **Only the line it surely means is ticked.** "Less sugar" ticks the
  granulated and shows the brown sugar unticked. A step that gives an amount of
  the same food is named, and stays.
- **What it can't place** ("use the big pan") is said, with a link to the edit
  page, where "Edit with AI" opens with the note in it (`?note=<entry>`).
- **One commit** has the recipe's lines and the note's mark (`applied`, a day,
  on the entry). Each line is named by its stored text (`changeLine.ts`), so if
  one changed since the page was opened, none is saved. **Undo** is in the same
  place until the page is left; after that it is the recipe's earlier versions.
- **A note marked so is no longer for next time**, on the recipe or a plan. It
  stays in the log. The tick "Stop showing this note" is on by itself once every
  wish is in the recipe; it can be the only thing saved ("Perfect!"). New words
  in the note bring it back.
- The recipe's own times aren't moved with a step's minutes.

## How long it took

- **"How long it took"** is in the form, in hours and minutes, on a new entry or
  an old one: `"minutes": 80` in the file.
- **The ticks offer it.** From the cook view's opening, or the first tick, to
  the last one (`View/Ticks/cookClock.ts`, `cook-clock` in the app's stored
  state), it says "Your ticks say about 1 hr 20 min; the recipe says 45 min",
  with a button that fills it in. It never fills itself in.
- **Left out:** any stretch of over 90 minutes with no tick, or over the
  recipe's own time if that is longer. Nothing is offered under five minutes, or
  with fewer than half of the steps ticked, or for a dish carried on from
  another screen part way: only the screen it was begun on has seen all of it.
  Clear ticks starts the time over, and its Undo puts it back.
- **On the recipe:** "Took you 1 hr 20 min; the recipe says 45 min." From two
  times on it is the middle of the last five. The log and the diary show each
  entry's own.
- The planner doesn't read it: a plan still goes by the recipe's times.

## The planner (72a)

A dish cooked in the three weeks before a plan, or on a saved meal plan in
that time or on the days being planned, is left out while others fit
(`curation/recentDishes.ts`). It is a cost (`RECENT_COST`, `planDays.ts`), not
a ban: a day's must target, "fish twice", a dish you name and a meal a
follow-up keeps all win, and the answer says what was left out and what is
back. It fades with age, and planned counts for less than cooked. Another
recipe of the same dish counts too. Breakfasts, snacks and a holiday's menu
repeat freely.

The same ask asked again is another week: the seed takes the run's id. The
"no model" picker and a plan of a few dinners read the same list. The log goes
into the run's answer only, never into the saved plan.

Measured on a copy of 1,093 recipes, five weeks running, twice: "5 dinners
for 2" repeated 4 of 30 mains within three weeks without it and none with it;
seven dinners with "fish twice" 12 of 48, then none; lunches and dinners at
2,000 kcal and 120 g protein 25 of 63, then 11 of 64, where the protein must
keeps bringing the same dishes back. No plan came back short.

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
  the whole log, newest first. `tickCooked` and `untickCooked` are a plan's.
- `editor/controller/actions/cooked.ts`: the page's server actions.
- `editor/src/cooked/MadeIt.tsx`: the button, form and list, handed to
  `RecipeView` as `cookedLog` and `afterCooking`. The export passes neither.
- `editor/controller/curation/cookedOnce.ts`: a dish logged under the device's own
  id, once however often it is sent.
- `common/util/cookedEntry.ts`: the entry's type and words.
- `editor/controller/curation/lookBack.ts` reads and writes a plan's answers;
  `common/util/planLookBack.ts` says when to ask and works out the next plan;
  `editor/src/lookBack/LookBack.tsx` is the form, handed to the plan page as
  `lookBack`.
- `editor/controller/curation/cookedPhoto.ts` makes a photo's files;
  `editor/src/cooked/KitchenDiary.tsx` is the diary, `CookedForm.tsx` the form
  every page shares.
- `editor/controller/curation/cookedNote.ts` saves a note's changes,
  `editor/src/cooked/NextTime.tsx` shows them.
- `usePlanTicks` (`GroupDetailPage/planState.ts`): the plan page's ticks. The
  plan page is the export's too, so it knows only the shapes in
  `common/util/planCooked.ts`, and the export hands it none.

## Not done

- The CLI, the HTTP API and the MCP tools: no seat reads or writes the log.

## Roger to confirm

- m01 the day is asked, today by default, so a dish logged the next morning is
  right.
- m02 the newest note stays up until a newer one replaces it, however many
  times the dish was made since.
- m03 the button is in the cook view only after the last step.
- m04 a tick off a plan is logged for the day it is ticked, not the plan's day.
- m05 three weeks away, planned or cooked.
- m06 "Start over" keeps the log.
- m07 "Too much" starts the next plan at half, "Too little" at one and a half.
- m08 answering Again or Change logs a dish that was never ticked off.
- m09 a week's plan offers the questions; only a holiday's opens them.
- m10 the diary shows one month at a time.
- m11 a dish with no photo of yours shows the recipe's picture in the list, and
  only yours are in the squares on top.
- m12 "less" starts at a quarter less, "way less" at half.
- m13 a note whose wishes are all in the recipe stops showing.
- m14 the time is start to finish, the oven's and the waiting's too.
