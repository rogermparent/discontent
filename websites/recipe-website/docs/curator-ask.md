# Pick a job, then ask: `/curator` and "How I read it"

Roger, 2026-12-25: "The builder vs prompt can be confusing, and pre filling
the form with text when selecting is not a good idea." Of four designs on a
comparison page, he picked **Just ask**. It replaced epic 66's "Build it"
panel, the row of nine kinds under the box, the guess line, the stage strip
and "Change and run again" (the no-model picker keeps that one).

A day later, using it: "i'd like it mostly the same but the first screen be
that "pick a job" variant and then go into the ask screen", what bothered him
being "the job picking and the assumed job from text being incorrect (assuming
"find new recipes" wanted it from the site and not online)", and "the "pick
Claude or qwen" step to be more persistent background configuration than a per
job selection". So since 2026-12-26 the jobs come first, a job decides, and who
answers is a setting.

## The rules

- **Nothing ever types in the box for the person.** A ready ask _runs_ with a
  tap; what is typed stays as it was, from job to job too. The only text the
  box arrives with is the reader's own, handed over from ⌘K or the home page
  (`?prompt=`).
- **The job picked decides what kind of ask it is; the words never do.**
- **With no job picked, say the reading before it runs, and ask when it could
  be either.** Never guess between your recipes and the web.
- **Never another model than the one set.** If it isn't here, say so.
- **The run says how the ask was read, and that is where it is changed.**

## The jobs (`editor/src/curator/`)

- `jobs.ts`, `PickJob.tsx`: `/curator` lists the jobs (Find new recipes online,
  Pick from my recipes, Plan dinners, Cook what I have, Tidy my recipes,
  Something else), then Tonight's ideas. `?job=<id>` is a job's ask, so Back
  returns to the list. The address changes in place (`ScreenLink`: a
  `pushState`, as `ComparePage` does), so a tap waits for nothing.
- `JobHead`: the job that is on, where it looks, All jobs, and for the two that
  are taken for each other the other one, one tap away.
- **Something else** is the ask with no job, and what an ask handed over
  (`?prompt=`) opens. `?run=`, `?show=waiting` and History are as they were.
- `jobAsk()`: a job's lines are one ask (57a would read each by itself), "Cook
  what I have" says "What can I make?" when the words don't, and a page's
  address is the open loop's under any job.
- With no model `/curator` is still the picker of a week of dinners
  (`PickerAsk`, which has what is left of `BuildPanel`), with no jobs.

## The ask

- `CuratorApp`: the box, the reading, who answers in a line, the job's ready
  asks (`ReadyAsks`; a few jobs also link the page that does part of it).
- `readyAsks()` are mostly `askComposer.ts` specs, so their words are ones the
  curator reads, sent with `built` as the panel's were. Those for new recipes
  show only where something can search the web. A test holds each to the kind
  it runs as.
- "5 dinners that use up what I have" is under Plan dinners and Something else
  while something is on hand. It is a plan, so it is not under Cook what I have.
- `readAsk.ts` reads an ask with no job, over the curator's own `guessAsk`.
  That one goes by the first words that match, so "find new chicken recipes
  with rice" was a search of your own recipes ("recipes with"). Here "new" is
  online unless the words plan; your own needs a word for yours ("my", "do I
  have"); the rest is asked about. Only the page reads this way: the CLI and
  HTTP still go by `guessAsk`, which is under `controller/agent`. A hand-off's
  `?intent=` stands unless it is only that guess.
- `WhichPlace`: the question back, "From your own recipes, or new ones online?"
  (`mine`, `online`, or "Something else", the open loop, `any`). So `/curator`
  never sends an unplaced ask as `auto` for the model to decide.

## Who answers

- Settings › Tools › "Who answers the curator" (`curatorModelSetting.ts`:
  `curatorModel`, `curatorNewerWebTools`), in the editor's own `settings.json`,
  so every device that opens that editor follows. Two editors each keep theirs.
- **Nothing saved**: Claude with its newer web tools where Claude is set up,
  else the editor's own model (`whoIsSet.ts`).
- **A saved model that has gone** is said under the box and in Settings, and
  nothing is asked of another.
- **Only the page's new asks read it.** A follow-up, "Ask again" and "Continue
  with Claude" stay with the model that answered. `recipes agent`, `POST
/api/agent` with no `model` and the `curator-drive` skill are unchanged:
  nothing that runs by itself starts to cost.

## How I read it (`Reading.tsx`, was `WishChips.tsx`)

Right under the run's title: the kind, how many, and each wish (58d's chips)
as 44 px parts, one panel open at a time.

- **Online for mine, or mine for online**, is one button under the parts
  (`curator-other-place`): a new run of the same words.
- An online ask that ran with no web search says so there.
- The **kind** asks again at once, as a new run. Everything else waits for
  "Ask again with these changes", which shows only once something changed:
  each ask can cost.
- **How many** shows for an online search whose words name a number.
  `recount()` puts the new number in the ask's own words, and reads it back
  with the server's `askedCount` to be sure it changed the right word.
- A plan's days and people have − and +; other wishes their words, Must and
  Remove. A quota ("2 × savory") and what shapes a plan have no Must, said.
- What it sends is unchanged from 58d: the wishes as written, after the run a
  follow-up followed.

Then come the results, then the one box, "Change it, or ask for more"
(right under them, never sticky: Roger, 66c), then the work log and notes.

## When an online search comes up short (`SearchAgain.tsx`)

Fewer than asked can mean there are no more, or that something refused. The
heads-up used to name the search engines only when nothing came back at all, so
"I found 1 of the 3" read as if that were all there is.

- **Who refused is said whenever a run found fewer than asked**: each search
  engine with its reason ("Brave (too many requests) refused some of my
  searches"), apart from one that was only slow, and each site that would not be
  read. Nothing is said of them when it found them all.
- **"Try again for 2 more"** sits under the heads-up, and runs only on a press.
  It is a follow-up ("Find 2 more") with the run's wishes as they were, so what
  was shown is left out and nothing is held twice. With none found it is "Try
  again": the same ask.
- **No retry when nothing refused**: the same search would find the same.
- It says that what refused may refuse again. SearXNG pauses an engine that
  refused, and a site that refused twice is left alone for an hour.
- **A part of a longer ask** names who refused but has no button: there is no
  follow-up of one part.

The outcome carries it as `unresponsive`, `refusedSites` and `failedSearches`.
`unresponsive` no longer means that the search was down; `searchDown` and
`searchJunk` do.

## "Import it anyway" (`ImportAnyway.tsx`)

Roger, 2026-12-30: ""import it anyway" should import in one click like the
regular import in curator", and "Allow for adding the site name at the end to
easily avoid overlap without switching screens". It used to open the import
form.

A page set aside as close to one of yours was never held, so the review lists
it apart (`close`, `controller/agent/closeImports.ts`) and counts it nowhere:
not in Waiting, not on the badge, and it can't be skipped. One press queues it
as a held Import is, with the same job, states, Done row and Retry.

- **"Add the site's name"** shows the whole name before the press, "Shrimp
  Scampi (Serious Eats)". It starts ticked only where the two would share a
  name or a page address. A name you have with the site's on it too is
  numbered: "… (Serious Eats) 2".
- **The site's name** is what most of your recipes from it call it, else its
  known name, else its address ("example.com"), so there always is one.
- **Unticked with a clash**, it keeps the page's name and is saved at
  `<slug>-<site>`, said on the card. Yours is never touched.
- The address is read again at the press. One that moved since the card was
  drawn writes nothing (409) and the card shows the new one. A page that is one
  of your recipes by now is said, not imported twice.
- A failed one offers the form as well, for a page the import can't read alone.
- It gets no tags from the ask: a set-aside page was never judged for them.

## Traps

- `controller/agent/**` was left alone on purpose: a change there runs the
  curator cases on the desktop. Its comments still speak of the panel.
- Focus moves by a counter and an effect, never after an `await` (55a).
- A panel does not take focus as it opens, except Add's: a phone's keyboard
  would cover the parts.
- Before 2026-12-25 the installed app kept the builder's choices with the
  ask; `readKeptAsk` drops them.
