# Just ask: `/curator`'s ask and "How I read it"

Roger, 2026-12-25: "The builder vs prompt can be confusing, and pre filling
the form with text when selecting is not a good idea." Of four designs on a
comparison page, he picked **Just ask**. It replaced epic 66's "Build it"
panel, the row of nine kinds under the box, the guess line, the stage strip
and "Change and run again" (the no-model picker keeps that one).

## The rules

- **Nothing ever types in the box for the person.** A ready ask _runs_ with a
  tap; what is typed stays as it was. The only text the box arrives with is
  the reader's own, handed over from ⌘K or the home page (`?prompt=`).
- **One box, one way to ask.** No builder and no kinds to pick.
- **The run says how the ask was read, and that is where it is changed.**

## The ask (`editor/src/curator/`)

- `CuratorApp`: the box, "Answered by …" (`WhoAnswers`: the model and Claude's
  newer web tools, folded), the ready asks (`ReadyAsks`), Tonight's ideas.
- `readyAsks()` are `askComposer.ts` specs, so their words are ones the
  curator reads, sent with `built` as the panel's were. The one for new
  recipes shows only where something can search the web. A test holds each to
  the kind it runs as.
- `WhichPlace`: when `guessAsk` places the words nowhere, one question comes
  back: "From your own recipes, or new ones online?" (`mine`, `online`, or
  "Something else", the open loop, `any`). So `/curator` no longer sends an
  unplaced ask as `auto` for the model to decide; the CLI and HTTP still may.
- `/suggest` and the footer's Suggestions land on the ask. With no model,
  `/curator` is still the picker of a week of dinners (`PickerAsk`, which has
  what is left of `BuildPanel`).

## How I read it (`Reading.tsx`, was `WishChips.tsx`)

Right under the run's title: the kind, how many, and each wish (58d's chips)
as 44 px parts, one panel open at a time.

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

## Traps

- `controller/agent/**` was left alone on purpose: a change there runs the
  curator cases on the desktop. Its comments still speak of the panel.
- Focus moves by a counter and an effect, never after an `await` (55a).
- A panel does not take focus as it opens, except Add's: a phone's keyboard
  would cover the parts.
- Before 2026-12-25 the installed app kept the builder's choices with the
  ask; `readKeptAsk` drops them.
