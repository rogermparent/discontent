# Epic 57 — Roger's answers on the epic 56 confirm page

> **This is the durable source of truth for epic 57.** Read it before
> touching how an ask with several parts is split
> (`controller/agent/intents/compound.ts`, `runAsked` in
> `intents/index.ts`), the curator's auto-approval of imports
> (`controller/agent/autoApprove.ts`, the `autoApprove` getter in
> `intents/runner.ts`), or saving a new plan from `/curator`
> (`src/curator/ResultCards.tsx`, `src/curator/ReplacePlanCard.tsx`,
> `controller/agent/review.ts`). The orchestrator updates the roadmap
> **Status** column and the **Now** line. Workers add their phase's
> **Results** and **Traps** under their own headings, with decision
> amendments numbered by phase letter (`Da1`, `Db1`…). Background:
> `agent-epic-56.md` (56b, a compound ask split into parts and its Db10,
> which kept self-approval out of parts; 56c, a plan replaced or saved as
> new), `agent-epic-53.md` (53b, a preferred-source import the curator
> approves itself), `agent-epic-54.md` (54a, the taken-slug offer) and
> `agent-epic-51.md` (intents run as plans, held writes, the case runner).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** 57d and 57c in progress (2026-12-02); 57a next, then 57b.

## Context

On 2026-12-02 Roger answered epic 56's confirm page
(https://claude.ai/artifact/4CXi8emEuUoHXmdBPg87xL, 28 rows: 25 OK, 2
changed, 1 OK with a note). Epic 56 is closed (main `5279a657`, docs
`615922f5`); the workstation runs `01fa0a45`, and the merges since are docs
only.

His words, and what each asks for:

| Row    | Answer        | Roger's words                                                                                                 | Phase |
| ------ | ------------- | ------------------------------------------------------------------------------------------------------------- | ----- |
| 56 b01 | change        | "Should it not split apart every distinct phase of the plan? If an alternative is better, explain to me why." | 57a   |
| 56 b06 | change        | "Why not, if one part of the ask is an import, just have it behave like a standalone one would."              | 57b   |
| 56 c02 | OK, with note | "Maybe prompt for a name pre-filled with a suggestion?"                                                       | 57c   |
| chat   | new           | (below, 57d) a follow-up to "get new recipes online" should show a new selection to import                    | 57d   |

Every other row stays as built.

Later the same day, after a real run (ask `01M8TA6W1PG2JA3TCRSR2NG1PY`,
"Find a new recipe for a pizza dough pinwheel…", then the follow-up
`01M8TAW55MCBNQ0FTC6M06V7N2`, "I'd like ones that have you make the pizza
dough…", both on Claude Sonnet 5), Roger wrote: "the follow-up looks like it
made a weird generic UI that included all recipes in a checkbox with JSON
info instead of links. Particularly this 'get new recipes online' flow will
be used the most and use follow-ups the most: the model should show a new
selection of recipes it found that turn to import rather than what it's
doing now". The ask ran the `online` plan and got its result cards; the
follow-up, by 51b's Db2, continued the open loop, so its three held
`recipe_import` calls showed in the generic review panel
(`src/curator/ReviewPanel.tsx`). That is 57d, and it runs first.

On b01 we talked it through in chat the same day. Splitting every phase of
a free-running sentence means guessing where one ask ends and the next
begins, and a wrong guess holds a write nobody asked for. Instead the
person says where the parts are: Roger, "Maybe we establish a convention
like splitting separate asks onto newlines to make it easy and intuitive to
make explicit?", then "yes, go ahead".

### The conventions agreed in chat (binding)

- **Each non-empty line is its own part, always.** List markers — `1.`,
  `1)`, `-`, `*`, `•` — are stripped. A single line runs as one ask, as
  today.
- **Within one line, splitting stays as 56b built it**: only a line that
  leads with a removal or a replace and goes on is split further.
- **Every line must be readable.** If one isn't, the whole ask holds
  nothing and the answer names that line (56 b02, OK'd).
- **Context carries down the lines** as 56b does: the occasion, and a dish
  taken off. A line that points back ("put **them** on the list", `BACK` in
  `compound.ts`) holds nothing for now; chaining one part's result into the
  next is a later step (a backlog row).
- **A hint beside "Ctrl+Enter sends":** "One ask per line to do several at
  once." Plain Enter already adds a line.
- It works the same on `pnpm recipes agent` and through the curator-drive
  skill.

## Roadmap

| Phase | What                                                                                                     | Size | Branch                    | Status |
| ----- | -------------------------------------------------------------------------------------------------------- | ---- | ------------------------- | ------ |
| 57d   | A follow-up to an online run runs the online plan again: a new selection, its own result cards; case v   | M    | `agent/57d-online-follow` | 🟡     |
| 57a   | One ask per line: each line a part, the hint, the CLI, the curator-drive skill; cases u and u2           | M    | `agent/57a-lines`         | 📝     |
| 57b   | An import inside a part behaves as a standalone one: preferred-source self-approval per part (after 57a) | S    | `agent/57b-part-imports`  | 📝     |
| 57c   | Name a new plan before it's saved: a name field pre-filled with the suggestion, checked on the server    | S–M  | `agent/57c-plan-name`     | 🟡     |
| w03   | The curator cases on qwen3.5:9b after the merges: v, u, u2, s, s2, r, t, g, h                            | —    | —                         | 📝     |

## Decisions

- **D1 — Autonomy**, as in epics 52–56: take the conservative, reversible
  choice and record it under **Roger to confirm**.
- **D2 — Nothing changes until it's accepted.** Every write the curator
  makes stays held until a click, except what 53b already lets it approve
  itself (a picked import from a preferred source, behind the Settings
  switch). 57b extends that one exception into parts and nothing else.
- **D3 — Read in code where a rule will do.** Lines are split in code, and
  every line is read by the same rules 56b uses for a part; nothing about
  where an ask ends is left to a model.
- **D4 — An unreadable line holds nothing.** One line the rules can't read
  stops the whole ask, and the answer names the line and quotes it.
- **D5 — Never a real model in tests or CI.** Tests use a stand-in model.
  The w03 rerun follows the curator merges, on qwen3.5:9b only in a GPU
  window agreed with the transcription session, and on Claude only up to $2 for the whole
  epic.
- **D6 — No new MCP tool.** The counts stay at 59 tools, 45 pre-approved.
- **D7 — The gate is GitHub CI.** The machine is short on memory: workers
  run no local heavy command (typecheck, vitest, Playwright) unless
  MemAvailable is at least 6 GB, and then only through the heavy slot.
- **D8 — Never write the real content repo.** No Pi deploy.

## 57a — One ask per line (56 b01)

`splitAsk` (`intents/compound.ts`) today splits only an ask that leads with
a removal or a replace and goes on. With two or more non-empty lines (list
markers stripped), each line becomes a part: a line that itself leads with
a removal or replace and goes on is split by the existing `readParts`, and
any other line goes through `readOne`. A whole line skips `ASK_LEAD` (the
person said it's an ask) but keeps `BACK`, `isPartIntent` and the offline
check. Explicit lines get their own, higher cap; `PARTS_MAX` stays for
inferred splits. `runAsked`'s unread answer gains a general form ("I read N
asks; line 2 (“…”) I couldn't read, so I changed nothing"); the intent
row's guess says "N asks"; `PromptForm` gets the hint; `pnpm recipes agent`
takes a multi-line ask (stdin or a file if an argument can't carry
newlines); the curator-drive skill says one ask per line. A backlog row for
"it/them" chaining across lines. Cases **u** (three lines: a removal on the
Thanksgiving plan, "put the pernil on the shopping list", "I bought eggs";
scored per part with `checkParts`, nothing else held) and **u2** (a line
that points back holds nothing and names the line).

### Results

An ask of two or more non-empty lines is now split by its lines
(`splitAsk` → `splitLines`), before any intent's plan runs; a single line
takes exactly 56b's path. The line rule lives in a light, browser-safe
module (`intents/lines.ts`: `readAskLines` / `askLines`, `ASK_LINES_MAX`,
`quoteLine`) and `guess.ts`'s `lineAsks` (the Da10 edges), which the
server's split and `/curator`'s intent row both read. After review, three
edges keep asks that worked before 57a working (Da10), a picked plan's
intent says it runs the lines (Da11), one line splits into at most
`PARTS_MAX` parts (Da12), and a lines run that held nothing keeps its note
as the card (Da13).

**Decisions (57a)**

- **Da1 — Explicit lines get their own cap, 8** (`ASK_LINES_MAX`); 56b's
  `PARTS_MAX` (4) stays for a split the curator infers within one line.
  The cap counts parts, so eight lines of which one goes on ("take the
  turkey off … and give me a plan for 8") is nine and over. Over the cap
  the whole ask holds nothing and says so: "I read 9 asks, one per line,
  and I take at most 8 at once, so I changed nothing. Send them as two
  asks." Nothing is silently dropped.
- **Da2 — Each line is read by 56b's rules, as the person's own ask.** A
  line that leads with a removal or a replace and goes on is split further
  by `readParts` (`leadOf`, unchanged); any other line goes through
  `readOne` with `wholeLine`: no `ASK_LEAD` needed ("the pernil on the
  shopping list" is a part on a line of its own, though it would be no new
  part after an "and"), but `BACK`, the part intents (`isPartIntent`) and
  55c's removal backstop (`looksLikeRemoval`) all stand. No model call per
  line (D3): a line the rules can't place is unread.
- **Da3 — A line it can't read holds nothing, and the answer says which
  and why** (D4; `LineUnread`, `linesAnswer`). The general form is "I read
  3 asks; line 2 (“the gravy”) I couldn't read, so I changed nothing. Say
  it as one plain ask, like “put the pernil on the shopping list”." with
  the line quoted (one line, at most 80 characters). The reasons the rules
  know are said: a line that points back ("… points back at another line,
  so I changed nothing: one line can't use what another one does yet"), a
  line that goes on from the one before (Da10 c), an online line with no
  web search here (56b's Db3, per line), and the piece of a line that goes
  on ("I couldn't tell what “add the ham” asks for on its own" — or, inside
  a line, a piece for the open loop). The outcome is 55c's shape for an
  unread ask: an empty `plan` change list with the answer as its note, and
  `lines` set (Da13). A single-line ask keeps 55c's and 56c's answers.
  After review the default answer ends "Put one whole ask on each line, in
  plain words, like “put the pernil on the shopping list”." (Da10 c).
- **Da4 — An ask of several lines settles its intent in code**
  (`guessAsk` in `guess.ts`, used by `settleIntent`, `intentAtStart` and
  the intent row). With `auto` the rules decide, never the classifier: the
  run must reach the split, which only a plan's intent does (`runAsked`),
  and a model's "organize" would send every line to the open loop. The
  intent is the first line's that a plan runs, else `plan`; `IntentChoice`
  gains `asks` (how many lines) and `why` says "3 asks, one per line". An
  online first line on a machine with no web search never falls back to
  the open loop (`job.ts`, `intentAtStart`): the split answers for it
  (Da3).
- **Da5 — A picked intent.** A plan's intent picked on the row still runs
  the lines as parts, each by its own words (56b's split runs first,
  whatever the intent; its choice says so since Da11). `organize` or `any`
  picked — or no intent at all (the CLI without `--intent`) — is the open
  loop, which reads the whole text as one ask, as before: the person asked
  for the loop.
- **Da6 — A follow-up is never split.** A follow-up runs the open loop
  (51b's Db2), so its lines never reach `runAsked`; 57d's follow-up to an
  online run is one new search even with several lines (57d's early return
  at the top of `runAsked` stays first when the branches meet).
- **Da7 — Context carries down the lines as down 56b's parts**: the
  occasion and what a removal took off reach a later new plan ("- take the
  turkey off the Thanksgiving plan / - give me a plan for 8" is 56b's case
  s shape over two lines). A line that points back holds nothing for now:
  chaining one line's result into the next is a backlog row
  (`backlog.md`, "Chain one line's result into the next"). The answer's
  list says "I read three things in your ask" as 56b's does, and parts
  are numbered as parts (a line that goes on is two).
- **Da8 — The page.** The new-ask boxes (the start box and the side
  column's "New ask") say "Ctrl+Enter sends. One ask per line to do
  several at once." (`PromptForm`'s `linesHint`); the follow-up box doesn't
  (a follow-up is the loop's, Da6). Typing two or more lines, the intent
  row presses no one intent and says "Looks like **3 asks**, one per line:
  each runs on its own, read by its own words."; a picked intent says
  whether the lines still run as asks (Da5). A run of lines shows "**3
  asks**, one per line, each read by its own words." with no intent
  pressed, then 56b's part cards, one per part.
- **Da9 — The CLI and the skill.** `pnpm recipes agent` keeps the ask as
  its words (a quoted argument carries newlines) and adds `--ask-file
<file|->` (one of the two, `agentAsk`), in `--help` too. `drive.sh start
<intent> -` reads the ask from stdin with its lines kept; several words
  as arguments stay one line. The curator-drive skill says to send several
  asks as one run, one per line, with `auto`.

- **Da10 — The edges of "each line is its own part" (57a review 1, the
  orchestrator's decision).** Before 57a some multi-line asks worked under
  `auto` — "Import these:" over a list of addresses, a bare list of
  addresses, "Tag these as winter:" over dishes, "what can I make with:"
  over items, and RunView's own "Import these recipes:" follow-up typed as
  a new ask — and 57a's first cut held nothing for all of them. Now:
  - **(a) A line ending in ":" heads a list**: it and the lines under it,
    up to a blank line or the next ":"-ending line, are one ask, read as
    the heading and its items joined with ", " ("Import these:
    https://a, https://b"; `readAskLines`). A prompt that is just one
    heading and its list is a single ask and takes the old whole-ask path
    (`guessIntent(text)`, else the classifier), exactly as before 57a.
    Beside other lines it is one part, and its "these" / "them" is its own
    list, never another line (`AskLine.list` skips `BACK`): "Put these on
    the shopping list: / - the pernil / (blank) / I bought eggs" holds the
    list's add and the pantry's tick. A line under a heading joins the list
    until a blank line, so an ask after a list needs one.
  - **(b) A line the rules guess as the open loop's** (`any`: a page's
    address; `organize`: tags, collections) **sends the whole prompt down
    the old whole-ask path** (`lineAsks` is `undefined`): parts can't hold
    the loop's work, and the loop handled these before. The intent row
    then shows the old guess, not "N asks".
  - **(c) The line named is the one that goes on.** "Find 3 pulled pork
    recipes / that use a slow cooker" named line 1 (no rule places "find 3
    pulled pork recipes" without the classifier); now a line the rules
    can't read whose next line opens with a continuing word (`CONTINUES`:
    "that", "which", "with", "and", "for" …) and can't be read either names
    the next line, and an unread line that itself opens so is named as
    going on: "I read 2 asks; line 2 (“that use a slow cooker”) goes on
    from the line before, so I changed nothing: put one whole ask on each
    line." It still holds nothing (D4). A line that points back is named
    for that first; a next line that reads on its own leaves the unread
    line named. Lines are numbered by ask, so a heading and its list are
    one "line" in the answer (the quote says which).
- **Da11 — A picked plan's intent carries `asks`** (`pickedAsks`, in
  `settleIntent` and `intentAtStart`): it runs one part per line as the
  rules' guess does, so its run is a lines run on the page (Da13), and an
  online intent picked with no web search never falls back to the loop for
  an ask of several lines (the online line is named, Da3). The run's row
  says "You picked **Shopping list**. Your lines run as **2 asks**, each
  read by its own words." A loop intent picked carries none.
- **Da12 — One line splits into at most `PARTS_MAX` (4) parts**, as a
  single-line ask does (57a review 3; `readLine`). Past it the whole ask
  holds nothing and names the line and what is past the cap: "I read 2
  asks; line 1 (“…”) goes on past 4 things, the most one line takes, so I
  changed nothing: “I bought eggs” is past them. Put each ask on a line of
  its own." `ASK_LINES_MAX` (Da1) still caps the whole.
- **Da13 — A lines run's outcome is kept whatever its kind, and it shows no
  one plan's steps** (57a review 2; `RunView`). The page kept an outcome
  only when its kind was the run's intent or `parts`, so a lines run whose
  first planned line was the list's, the pantry's, online or the
  homepage's dropped its note and showed that intent's plan steps for a
  run that did nothing. Now a run whose intent carries `asks` keeps its
  outcome and has no "The plan" panel; the note (`ChangesOutcome.lines`)
  is said on the card under "Nothing changed" (`curator-lines-note`), not
  only in the folded answer.

**Code** (editor): `controller/agent/intents/lines.ts` (new);
`intents/compound.ts` (`splitLines`, `readLine`, `whyUnread`,
`linesAnswer`, `LineUnread`, `AskPart.line`, `readOne`'s `wholeLine`);
`intents/index.ts` (`linesUnread`, the offline line); `intents/guess.ts`
(`lineAsks`, `guessAsk`, `pickedAsks`, `IntentChoice.asks`,
`intentAtStart`); `intents/classify.ts`; `intents/lists.ts`
(`ChangesOutcome.lines`); `job.ts` (no loop fallback for lines);
`src/curator/PromptForm.tsx`, `CuratorApp.tsx`, `IntentRow.tsx`,
`RunView.tsx`, `ResultCards.tsx`; `cli/commands/agent.ts`,
`cli/index.ts`; `scripts/curator-cases.json` (u, u2);
`.claude/skills/curator-drive/SKILL.md` and `drive.sh`.

**Cases.** **u**, three lines — "take the cranberry curd tart off the
Thanksgiving plan", "put the pernil on the shopping list", "I bought eggs"
— a `parts` case scored by `checkParts`: s's removal, m's `shopping_add
{recipe: pernil}`, p's `shopping_check {names: [eggs]}`, nothing else
held. **u2**, "take the cranberry curd tart off the Thanksgiving plan" /
"put them on the shopping list" — a `change` case with `none` and
`onlyHeld`: nothing held at all (not even line 1's removal), and the
answer names line 2, quotes it and says it points back.

**Tests** (stand-in model only, D5):

- `test/curatorLines.test.ts` (new): the lines (markers `1.` `2)` `-` `*`
  `•` stripped, blank lines and `\r\n`, a number that is no marker); a
  three-line split, each part its line and intent; a line with no ask's
  word; a line that goes on split further; a single line exactly as before
  (56b's split, and the asks it never split); unread lines named (no rule,
  a piece of a line, `BACK`, the loop's, a removal it can't read); the cap
  (nine lines; eight lines that come to nine parts); `linesAnswer`'s
  wording; `guessAsk`, `settleIntent` (no model call) and `intentAtStart`
  (no loop fallback for an online line); `agentAsk` (words, `-`, both,
  neither, empty). End to end through `runAgentJob`: case u's shape (three
  parts, three held calls, only each line's own read sent to the model, the
  answer's list, nothing written, case u's scorer passing); the occasion
  carried from line 1 into line 2's plan for 8; case u2's shape (nothing
  held, no model call, u2's scorer passing); an unreadable middle line
  (its note the outcome, `lines` set, whatever the intent); an online
  first line with no web search. After review: Da10's examples — each
  heading-and-list ask and the bare address list read whole with the old
  guess and no split, a heading's "these" as its list, a loop line sending
  the whole ask the old way (also at the start), the line that goes on
  named (four shapes), and end to end the pulled-pork ask (nothing held,
  line 2 named) and a heading's list beside "I bought eggs" (two parts,
  two held calls); Da11's `asks` on a picked plan's intent (none on the
  loop's or a single line; picked online never falls back); Da12's cap per
  line (five on one line, four plus one).
- `test/curatorDriveScript.test.ts`: `drive.sh start auto -` posts the
  lines as one ask; several words stay one line; empty stdin is refused.
- `test/curatorCases.test.ts` and `test/curatorLists.test.ts`: the pinned
  case lists gain u (parts) and u2 (change).
- **Playwright** (`curator-intents.spec`, "57a: one ask per line …"): the
  hint beside Ctrl+Enter, read with the box; three numbered lines on the
  row as "3 asks" with no intent pressed (one line guesses as before); Start
  posts the lines as one ask (the start stubbed); the run's row says 3
  asks; no "The plan" panel; three part cards, each one change; Save on
  part 2 posts only its call; axe clean. After review, "57a: a line it
  couldn't read — the note on the card, no plan's steps" (Da13): a lines
  run whose intent is the list's and whose outcome is the unread note
  shows "Nothing changed" and the note on the card, no "The plan" panel,
  no review; axe clean.

**Gates.** None run locally at first (D7): MemAvailable was 3.0–4.9 GB,
under the 6 GB floor, so no typecheck, vitest or Playwright here; CI is the
gate. After review, none again: a vitest run of the curator files queued
behind other sessions' heavy jobs while MemAvailable fell from 7.2 GB to
1.4 GB, and was cancelled before it started; `tsx` checks of `splitAsk`,
`guessAsk` and `intentAtStart` on every review example (about 25 asks).
Prettier ran on every changed file; `tsx` checks of `splitAsk`,
`guessAsk` and `linesAnswer` on 13 asks; `drive.sh start` against a stub
server (stdin lines, words, empty stdin).

**Visual baseline.** The hint moves `curator-idle` (`curator.spec`, the
start box in the main column); the side column's box is outside every
snapshot's `curator-main`. It needs a Docker regen
(`--update-snapshots` on `curator.spec.ts`), not done here (memory).

#### Roger to confirm (57a)

1. Da1: at most 8 asks at once; a ninth line holds the whole ask and says
   to send two asks.
2. Da2: a line of its own needs no ask's word ("the pernil on the shopping
   list" runs as the list's), but a line the rules can't place is never
   sent to the model to guess: it holds the whole ask.
3. Da5: picking "Organize and tag" or "Anything" for an ask of several
   lines gives the open loop the whole text as one ask (no parts).
4. Da7: "put **them** on the shopping list" after a plan line holds
   nothing yet; chaining is a backlog row.
5. Da10 (a): a line ending in ":" and the lines under it (to a blank line)
   are one ask, so an ask typed right under a list joins the list — leave
   a blank line after a list.
6. Da10 (b): one line that is the open loop's (an address, tagging) runs
   the whole prompt as one ask through the loop, as before 57a, not as
   parts.
7. Da10 (c): an ask broken over two lines ("… / that use a slow cooker")
   holds nothing and names the second line, rather than joining them.

## 57b — An import inside a part behaves standalone (56 b06)

56b's Db10 kept the `autoApprove` getter (`intents/runner.ts`) undefined
while a part runs, so a preferred-source pick inside a part stayed held.
57b lets it through: `autoApproveImports` (`controller/agent/autoApprove.ts`)
finds the online parts inside a `PartsOutcome` and approves only those
parts' picked imports, by their call ids, under the same rules as a
standalone online run (53b, the Settings switch). Every other part's held
calls stay held. 56b's tests that pinned "never in a part" change with it.

### Results

## 57c — Name a new plan before it's saved (56 c02)

A held `group_create`'s Save — the plan card's "Approve …", the replace
card's "Save as a new plan", a part's plan card — opens an inline,
labelled name field pre-filled with the suggestion, with Save and Cancel.
Focus goes to the field on open and to the status after Save (55a's rule:
a counter and a `useEffect`, never a focus after an `await`). On the
server, `ReviewDecisionInput.name` is accepted only for a held
`group_create`, trimmed and bounded to the group form's limit; a blank
name keeps the suggestion; the slug follows the new name through a
free-slug check at apply time and never overwrites a group. `applyReview`
validates it and never trusts the client.

### Results

## 57d — A follow-up to an online run shows a new selection (chat, 2026-12-02)

Since 51b (Db2) a follow-up always continues the open loop, whatever the
run it follows was. 57d replaces Db2 for one case: a follow-up to a run
whose intent was `online` (directly, or through a chain of follow-ups whose
root was) runs the online plan again. The plan reads the parent's ask and
the follow-up together, so the follow-up's wishes ("make the pizza dough,
not store-bought") become constraints the judge weighs, and the subject
stays the parent's unless the follow-up names a new one. Recipes already
proposed earlier in the chain are left out, so the answer is a new
selection; "already have" is checked as today. The result is a fresh
`online` outcome with the same result cards as a first search (links,
meets and misses, one held import per pick, 53b's preferred-source
approval). Every other follow-up keeps continuing the open loop. The
follow-up row on `/curator` says it searched again. Case **v**: a follow-up
to an online run, scored as an online case, with none of the parent's picks
repeated.

### Results

## w03 — The curator cases on qwen3.5:9b

After 57a–57d merge: cases v, u, u2, s, s2, r and t, plus g and h, on
qwen3.5:9b in a GPU window agreed with the transcription session, on a scratch clone of
the content repo. Each miss becomes a case and a fix.

### Results

## Close-out

(Orchestrator: merges, reruns, workstation, Roger to confirm.)
