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

**Now:** closed 2026-12-02 (main `bc60abf3`; the workstation runs it). w03
done: 16/18, then v 2/2 after 57e. Nothing owed.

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
| 57d   | A follow-up to an online run runs the online plan again: a new selection, its own result cards; case v   | M    | `agent/57d-online-follow` | ✅     |
| 57a   | One ask per line: each line a part, the hint, the CLI, the curator-drive skill; cases u and u2           | M    | `agent/57a-lines`         | ✅     |
| 57b   | An import inside a part behaves as a standalone one: preferred-source self-approval per part (after 57a) | S    | `agent/57b-part-imports`  | ✅     |
| 57c   | Name a new plan before it's saved: a name field pre-filled with the suggestion, checked on the server    | S–M  | `agent/57c-plan-name`     | ✅     |
| w03   | The curator cases on qwen3.5:9b after the merges: v, u, u2, s, s2, r, t, g, h                            | —    | —                         | ✅     |
| 57e   | w03's miss: a follow-up's picks meet its own wish — fewer than asked, or none, said, never a miss        | S    | `agent/57e-follow-fits`   | ✅     |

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
(`--update-snapshots` on `curator.spec.ts`, `curator-idle-e2e.png`),
not done here: the heavy slot was held clear for the transcription session when the
branch was pushed, so the orchestrator runs it once the slot clears.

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
57b lets it through: the getter now hands the online part the same
approval a standalone online run gets, called at the end of that part on
that part's own picks alone (by their `call_plan_<n>` ids), and
`autoApproveImports` (`controller/agent/autoApprove.ts`) checks each under
53b's rules and the Settings switch. Every other part's held calls stay
held. While the switch is on, the page's "nothing is written" lines name
the exception. A pick whose page another card of the conversation still
offers is never the curator's to import.

### Results

An online part of an ask now behaves as a standalone online run: at the
end of that part, the curator imports its picks from a preferred source
itself, under 53b's rules and behind the same Settings switch, and the
part's card shows them as a standalone search's card does ("Approved by
the curator", its commit, Undo in Git). Every other part's held calls stay
held (D2). This covers both kinds of parts: an ask of several lines (57a)
and a compound ask on one line (56b). 56b's Db10 is gone.

**Decisions (57b)**

- **Db1 — The approval runs inside the online part, through 53b's own
  hook.** The `autoApprove` getter (`IntentRun`, `intents/runner.ts`) no
  longer goes blank while a part runs. The online plan's step 8 calls it
  at the end of its part with that part's `proposed`, exactly as at the
  end of a standalone run, so the part's `OnlineOutcome` carries `auto`
  and its answer says what was imported ("2 from your preferred sources
  imported, approved by the curator; 1 held for your OK"). The brief
  suggested a pass over the finished `PartsOutcome` instead. That would
  give the same writes, but the part's answer would be written before its
  imports and would have to be patched afterwards. This way the hook is
  the same code a standalone run uses, with nothing to keep in step.
  `autoApproveImports` is unchanged: it still checks each call against
  this run's held calls (`call.job === jobId`) and re-runs every 53b
  check (Db3 there).
- **Db2 — A part approves only the calls it held itself, by id.** Inside
  a part, the getter hands the approval only the picks whose call is the
  part's own: a `call_plan_<n>` numbered from the part's first call on
  (`partFrom`, set by `asPart`; `planCallNumber`). An earlier part's
  call, a call with no id and a loop call (`toolu_…`) are never passed,
  so one part can never approve another part's call. Today the online
  plan only proposes its own calls anyway; this is the guard that keeps
  it that way. Each pick it leaves out says so in the step log, as a
  standalone run's do: "held for you: … (no held call of this part)"
  (review 3).
- **Db3 — `job.ts` hands the approval to any held plan run with the
  switch on, not only to an online one.** Under 57a, an ask of several
  lines takes the intent of its first line, so "I bought eggs / 3 new
  pulled pork recipes" runs as the pantry's. A single-line compound ask
  can likewise take another intent's guess. Gating on `planned ===
"online"` would have kept such an online part held. Only the online
  plan ever calls the hook, so a plan with no online part approves
  nothing, and nothing changes for the open loop, an unheld run (the CLI
  without `--hold`) or the switch off. Settings' switch is read once per
  plan run.
- **Db4 — When it runs: at the end of its part, before the next part.**
  As a standalone run's approval does at the end of the run. Imports a
  part approved stay written if a later part fails or the run is
  stopped. A later part reads them as recipes you have, just as it would
  if you had asked twice. Today no line can use another line's result
  (`BACK` holds the whole ask), so no later part depends on them.
- **Db5 — The whole answer says so.** When an online part's pick was
  imported, the list of parts opens "I read two things in your ask. Each
  is held on its own, to save or skip by itself, but for what the curator
  imported itself from your preferred sources, said in its part:".
  Otherwise the wording is unchanged, so 56b's and 57a's pinned answers
  still hold.
- **Db6 — The page needs no change.** `PartCard` already draws an online
  part with the same `OnlineResults` cards a standalone search uses, on a
  review filtered to that part's calls (`partReview`). An applied call
  with `auto` is drawn as "Approved by the curator" and counted among the
  card's own calls (`cardCallIds`), never the generic review panel's. A
  unit render pins this: the part's online cards match the standalone
  ones attribute for attribute and text for text. So there is no
  Playwright spec and no baseline change.
- **Db7 — The case runner and the cases are unchanged.** The runner
  passes `autoApprove: false` (53b), because its scorers count held
  imports. So cases u, s and s2 still score every part's calls as held.
  The curator-drive skill now says an online part's preferred picks
  arrive already applied, as a standalone run's do.
- **Db8 — "Nothing is written" names the exception (review 1).** With
  approval handed out, a whole later part of a held run can be written
  before anyone clicks, so the page's two plain promises were wrong:
  the live line under the results ("Nothing is written until you say
  so") and the held line in "What it did" ("Held for you to review —
  nothing is written yet"). `job.ts` now settles the approval before the
  run's start record and stamps `autoImports: true` on it when the run
  hands approval out (a held plan run, preferred sources set, the switch
  on). The conversation carries it onto each ask's `UserItem`, from that
  ask's own run's start record. Both lines then go on ", except picks
  from your preferred sources, which the curator imports itself"
  (`AUTO_IMPORTS_EXCEPT`, `runSummary.ts`). With the switch off, on the
  open loop, or in an unheld run they read as before. The wording is the
  same for a standalone online run, whose promise was just as wrong
  before.
- **Db9 — A page a card of the conversation still offers is never the
  curator's (review 2).** A follow-up that asks `online` of a
  conversation that never searched gets no 57d follow-up search, so an
  ask of several lines splits into parts with nothing left out. Its
  online part could re-pick a page an earlier run still holds and import
  it itself, and the earlier card's Import would then fail on the slug,
  or import a duplicate when taken slugs are renamed. It is closed both
  ways:
  - **(a)** Such a run's online plan leaves out every page the
    conversation holds (`IntentRunOptions.leaveOut`, from 57d's
    `heldImportsIn` over the earlier records, keyed by `shownKey` with
    57d's `shown`).
  - **(b)** `autoApprovalCheck` refuses a pick whose page (its URL or
    where it landed, by `shownKey`) any other held `recipe_import` in
    the run's transcript still offers undecided, the earlier runs'
    included: "the same page waits for you on another card of this
    conversation". Once that card is decided, the pick goes through the
    other checks as usual.

**Code** (editor): `controller/agent/intents/runner.ts` (the getter,
`partFrom`, `planCallNumber`, `asPart`, the dropped picks' log,
`leaveOut`); `controller/agent/job.ts` (the gate, Db3; `autoImports` on
the start record, Db8; `leaveOut`, Db9); `controller/agent/intents/compound.ts`
(Db5, the header); `controller/agent/autoApprove.ts` (Db9's `waiting`
check, the header); `controller/agent/intents/online.ts` (Db9's leave
out); `controller/agent/transcript.ts`, `controller/agent/conversation.ts`,
`controller/agent/runSummary.ts`, `src/curator/RunView.tsx` (Db8);
`.claude/skills/curator-drive/SKILL.md`.

**Tests** (stand-in model only, D5):

- `test/curatorAutoApprove.test.ts`, "an online part approves its own
  preferred picks, as a standalone search (57b)", end to end through
  `runAgentJob`:
  - Two lines (an online find, then "I bought eggs" with eggs on the
    list), switch on: the two preferred picks are imported (two commits,
    `auto` on the part's outcome, their call ids among the online part's
    and none of the pantry part's). The third pick and the pantry's
    `shopping_check` stay pending. The answers are as in Db5.
  - The same with the switch off: nothing approved, four pending, no
    `agent.autoapprove` step, the answer as before.
  - The lines swapped, so the run's intent is the pantry's (Db3): the
    preferred pick is still imported.
  - An online part with no pick from a preferred source: all held, each
    "not from a preferred source" in the step log.
  - A compound ask on one line ("take the turkey off the Thanksgiving
    plan and find 3 pulled pork recipes I don't already have"): the
    removal stays pending and the plan keeps the turkey. The online
    part's preferred pick is imported.
- The same file, "IntentRun.autoApprove inside a part (57b, Db2)": inside
  a part started after two calls, the approval gets only
  `call_plan_3`/`call_plan_4` (not `call_plan_2`, a call with no id or
  `toolu_01`). Outside a part the hook is handed through unchanged, and
  with no approval set it is absent inside a part as well as outside.
  Plus `planCallNumber`.
- `test/curatorResultCards.test.tsx`, "an online part's cards show the
  curator's import as a standalone search's (57b)": the same online
  outcome and review, drawn alone and as part 1 of two, gives identical
  cards. The applied one shows "Approved by the curator" and "Undo in Git"
  with no buttons, the pending one has its buttons, part 2 keeps its own
  Approve, and `cardCallIds` claims all three calls.
- After review: Db2's log lines (`IntentRun` on a recording log);
  `autoApprovalCheck` holding a page that waits on another card (by a
  `?utm=` spelling and by where it landed) and passing another page;
  end to end, a loop follow-up's own held import of a page the first
  run's card still offers stays held, then imports once that card is
  skipped (Db9 b); a follow-up asking `online` of a loop run, split by
  its lines, leaves the loop's held page out of its picks and imports
  only its own preferred one (Db9 a); `curatorRunSummary.test.ts`: the
  held line with and without `autoImports`, and each ask of a follow-up
  read by its own run's start record (Db8).

No earlier test pinned Db10 (`curatorCompound.test.ts` and
`curatorLines.test.ts` run with no preferred sites), so none had to change.

**Gates.** None run locally (D7: MemAvailable 1.3–1.5 GB, under the 6 GB
floor). `tsx` checks of the getter and `planCallNumber`, the held line
with `autoImports` (Db8) and `autoApprovalCheck`'s `waiting` rule (Db9)
gave the values the tests pin. CI is the gate. Prettier ran on every
changed file.

#### Roger to confirm (57b)

1. Db4: an online part's preferred-source imports are written at the end
   of that part. If a later part fails, or you stop the run, they stay
   written, as a standalone search's would. Undo each one in Git.
2. Db5: the answer's list of parts says when the curator imported
   something itself. The part's own card says which ones.
3. Db8: with "Import from these without asking" on, the page says
   "Nothing is written until you say so, except picks from your
   preferred sources, which the curator imports itself" (and the held
   line likewise) on every held plan run, even one with no online search.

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

Branch `agent/57c-plan-name`. Built as specified; no MCP tool, no
`indexVersion` change, nothing written to the real repo.

- **The field** (`src/curator/PlanNameSave.tsx`, one component for all
  three cards). The plan card's "Approve" (`PlanResult` in
  `ResultCards.tsx`, which is also a part's plan card, 56b) and the replace
  card's "Save as a new plan" (`ReplacePlanCard.tsx`) now open an inline
  form in place of the button: a labelled field ("Name the new plan")
  pre-filled with the suggested name, Save and Cancel, and a hint ("Its
  address follows the name. Left blank, it is saved as “…”"). Opening
  focuses the field with its text selected; Enter saves; Escape or Cancel
  closes it and gives focus back to the button that opened it (a counter
  per open/close and an effect, as 55a). After Save the cards' existing
  state-line focus runs unchanged (`HeldActions`' effect; the replace
  card's `answered` counter). Buttons are `min-h-9`; the field is the
  library's `Input`, `maxLength` `PLAN_NAME_MAX`. A refused Save keeps the
  field open with the name typed, the card's alert beside it. The
  `ResultCards.tsx` edit is small: a `named` prop on `HeldActions` that
  swaps its apply button for the field, `name` on `useDecide`'s choice, and
  `PlanResult` reading `savedAs`.
- **The server** (`controller/agent/review.ts`). `ReviewDecisionInput.name`
  (the route's schema takes `name`, bounded there only as a body's size).
  `planNameOf` checks it with every other decision, before anything runs.
  It is refused (400 `validation`) on a call that isn't a held
  `group_create`, on a skip, or when it isn't a string. Invisible format
  characters (`\p{Cf}`: zero-width, bidi) are dropped; control characters
  and runs of whitespace become one space; then it is trimmed. A name that
  differs from the held suggestion and is longer than `PLAN_NAME_MAX` is
  refused; the suggestion itself never is (review 1). Blank keeps the
  suggestion. A name of a plan you already have (Dc6) is refused with a 409
  `slug_conflict`. At apply time `namedPlanInput` sets the group's `name`
  and a slug from `freeGroupSlug` (its parameter widened to
  `Pick<IntentRun, "ctx">`), so a taken slug gets `-2`, `-3`… and the plan
  there is untouched. The slug is found in the apply loop, after any plan
  the same Save made before it. The same name at the same slug runs the
  held input as it was, so no other input is recorded.
- **The suggestion fits the field** (review 1). 56c's "<plan> (new)" was
  uncapped and could pass 80. `newPlanName` in `planReplace.ts` now
  shortens the plan's part (`cleanText`, with an ellipsis), so the whole
  name stays within `PLAN_NAME_MAX` and " (new)" still shows.
- **Saying where it went.** A review row for an applied `group_create`
  carries `savedAs: {name, slug}` (`savedPlan` in `held.ts`: the
  decision's input, else the call's; the slug its write reported). The
  row's `phrase` uses the name the person sent whenever the decision
  recorded one, so a named create that failed is said by that name too
  (review 5). The plan card shows the saved name in its title, "Saved as
  “X”. Open the plan" when the name changed ("Saved. Open the plan" when
  it didn't), and the link goes to the saved slug. The replace card's
  "Open “X”" does the same. A reopened run reads the same review, so it
  shows the same. `decisionsNote` tells a follow-up's model "approved and
  written as the plan “X” (slug x)" when the person renamed it.
- **A refused Save** (a taken name, or any other refusal) keeps the field
  open with the name typed. The card's alert says why, and the field is
  `aria-invalid`, described by the alert, and focused again once the alert
  has rendered (an effect on the error). Escape does nothing while a Save
  is in flight, as Cancel is disabled then (review 3).
- **Decisions.**
  - **Dc1 — the bound is 80 characters** (`PLAN_NAME_MAX` in `held.ts`).
    The group form has no limit of its own (`GroupFormSchema` and
    `GroupInputSchema` only need a non-empty name), so the bound is the
    one the plan's read already puts on a model-given name
    (`cleanText(answer.name, 80)` in `buildPlan`). It is the same as the
    shopping list names' `maxLength={80}`.
  - **Dc2 — the slug follows any name given, even the suggestion.** When
    `name` is sent, the slug is `freeGroupSlug(name)` at apply time.
    Unchanged, that is the held slug if it is still free. If another plan
    took it since the run, it is the next free one, where before 57c the
    write failed as a conflict. Without `name` (an older client, Save all,
    the generic review panel, the curator-drive skill's API posts) the held
    input runs exactly as before.
  - **Dc3 — 54a's slug choices don't combine with a name.** `slug`,
    `suffix` and `retry` were already refused on anything but a held import,
    and `name` only goes with a `group_create`, so one decision can never
    carry both. A `group_create` that failed stays failed, with no retry,
    as before.
  - **Dc4 — a name on a skip is refused**, not ignored: the cards never
    send one, so it would be a client bug.
  - **Dc5 — the field replaces the button in its row** (`basis-full`, so
    it takes its own line). The card's other buttons (Skip, Replace) stay
    usable while it is open, and either one decides the card as before.
  - **Dc6 — a new plan never takes the name of a plan you have.** Two plans
    of one name would make "my X plan" ambiguous (55c's finder; the reason
    56c names its suggestion "… (new)"). Whenever `name` is sent (blank
    counts as the suggestion's name), it is folded (case, accents) and
    compared with every group's name. A match is a 409 `slug_conflict`,
    "You already have a plan called “X”; pick another name.", with nothing
    written. A listing that can't be read refuses nothing, and the slug
    check still never overwrites a group. A Save without `name` is not
    checked, so it behaves as before 57c.
- **Tests (stand-in model; none run locally).**
  - `test/curatorPlanName.test.ts` (new) runs 56c's replace ask end to end
    and checks the review:
    - a new name saves the plan under that name, at a slug from it, with
      `savedAs`, the phrase, a reopened review and the follow-up note;
    - a blank name keeps the suggestion;
    - an unchanged name records no other input;
    - the name of an existing plan, in any case, is refused with a 409,
      and so is a blank once a plan has the suggestion's name; nothing is
      written (Dc6);
    - format and control characters are dropped or turned into spaces,
      and a name of invisible characters only keeps the suggestion;
    - another name with the existing plan's slug lands at
      `christmas-baking-2`, and the plan already there is untouched;
    - a slug taken after the run is suffixed;
    - `name` on the `group_set_items`, on a skip, over the bound, or not a
      string is refused, nothing written, and a refusal in one decision
      stops the whole Save;
    - exactly 80 characters is accepted;
    - `newPlanName` keeps a long plan's suggestion within the bound;
    - `savedPlan` and `decisionsNote` as units.
  - Playwright: `curator-intents.spec.ts` has a new stubbed test, "57c:
    Approve opens a name field…". It checks that the field is pre-filled,
    focused and selected; that Cancel and Escape save nothing and give
    focus back to Approve; and that a new name is posted, the state line
    takes focus and says "Saved as “…”", and the link and title change. The
    stub answers a named decision with `savedAs`. The existing plan-card
    test now saves through the field (Enter), with `name` in the POST.
  - `curator-replace.spec.ts` (real server, stand-in Ollama): "Save as a new
    plan" goes through the field. A new test cancels first, then tries the
    replaced plan's own name in another case. That is refused: the alert
    names the plan, the field stays open, focused and `aria-invalid`, and
    the chip still says Held. It then saves as "Week of May 4.", which
    lands at `week-of-may-4-2`; the old plan is unchanged and the
    suggestion's slug is never made.
- **Gates.** Memory stayed under 6 GB (1.3–2.2 GB available), so no
  typecheck, vitest or Playwright ran locally, per D7; CI is the gate.
  ESLint ran on the changed files (clean), and a `tsx` check covered
  `savedPlan`, `decisionsNote` and the name clean-up. No screenshot moves:
  no spec takes a `toHaveScreenshot` of `/curator`.
- **Roger to confirm.**
  - The 80-character bound (Dc1).
  - A new plan is refused the name of any plan you have (Dc6), so it is
    never saved under a duplicate name.
  - No slug on the card: a renamed plan says its name, and the link goes to
    the slug (the orchestrator's call).

### Traps

- **The local prompt budget test was date-dependent.** The local system
  prompt carries `agentToday()` ("2026-12-02 (Wednesday)"). On a
  Wednesday, the longest weekday name, `test/agentLocal.test.ts`'s
  on-the-wire check ("reach every Ollama turn…") came to 3,501 tokens,
  one over `LOCAL_PROMPT_BUDGET_TOKENS` (3,500). PR #416's CI ran on
  2026-12-02 and failed on it; `main` failed the same way that day. Now:
  - That test fakes only `Date` to Wednesday 2026-12-02, noon
    (`vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true })`,
    real timers restored after). Fetch and timers stay real, and its
    `agentSystemPrompt(…, { now: new Date() })` check reads the same faked
    day.
  - The other budget test already used Wednesday 2026-10-21; it now asserts
    that it does.
  - The budget is 3,550, measured on a Wednesday. That still leaves at least
    5k of the 8,704-token line.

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

**Built** (branch `agent/57d-online-follow`):

- **Routing** (`intents/guess.ts` `followUpIntent`, `intents/classify.ts`
  `settleIntent`, `job.ts`, `runs.ts`). A follow-up that names no intent (the
  page's and the CLI's way) or `auto` runs the online plan when the
  conversation it continues searched online; the run's intent is
  `{id: "online", by: "follow-up", why: "a follow-up to a search online: a
new selection"}`. `intent: "online"` with a `runId` is now accepted (by
  `asked`); `any` keeps the loop; any other intent with a `runId` is still
  refused (400). `intentAtStart` answers the same at the start, with
  `fellBack` where there is no web search (the loop then runs, as for a first
  online ask). The CLI (`recipes agent --run <id>`) goes through
  `startAgentRun`, so it routes the same; its line says "searched again".
- **The conversation** (`intents/onlineFollow.ts` `onlineChain`, read from
  the job store). Walking up from the run continued, a follow-up that only
  carried the conversation on (no intent, or Db2's `any`/`default`) is
  passed over; the first run with an intent of its own decides (Dd1). From
  the online runs met on the way: the first online ask, the newest run's
  read (`subject`, `count`, `constraints` from its outcome) and every page
  each proposed.
- **Reading the follow-up** (`online.ts` `readFollowUp`,
  `ONLINE_FOLLOW_READ_SYSTEM`, `followReadUser`, `mergeFollowRead`). One
  schema-bound call (`intent_online_follow`, task "read the ask" so the plan
  steps light as before) is shown three labelled lines — `Earlier ask:`,
  `Read as:`, `Follow-up:` — never one ask joined by a newline. Code then
  settles the dish (Dd2), the count (Dd3) and the constraints (Dd4). The
  words the code reads for a video or variety, and the pick's `Ask:` line,
  are both asks on one line: `<first ask> — then: <follow-up>`. The
  queries carry the follow-up's own wishes (not negated), not every
  constraint of the conversation.
- **A new selection** (Dd5): every page shown before is left out by source
  key in step 4 and again after a read's redirect; "already have" runs as
  today.
- **The result**: a fresh `online` outcome with `followUp: {after, shown}`;
  the answer opens "Searched again, leaving out the N recipes shown
  before." `/curator` (`RunView`, `ResultCards`) shows the plan's steps and
  the online cards for a follow-up that searched again, a line "Searched
  again: Find new recipes online, a new selection for your follow-up." in
  place of the intent row, the cards' heading "Searched again · …", and a
  "Shown before · left out of this search" list of the earlier picks as the
  same cards (Import / Skip, their state), so no held import of the
  conversation falls to the generic review panel. Only the newest ask's
  answer folds behind the cards. `continues` stays on the spec: the chain,
  history and review notes link as before.
- **53b on a follow-up** (Dd7): the curator approves a follow-up's
  preferred-source picks exactly as a first search's (the Settings switch);
  never an earlier run's calls.
- **Call ids** (Dd6): `IntentRun` counts its `call_plan_<n>` on from the
  conversation's highest (`planCallsIn`, `IntentRunOptions.callsBefore`).
- **Case v** (`curator-cases.json`, `agentMeasure.ts`, `agent-measure.ts`):
  a `new-imports` case gains `follow`; the runner runs the ask, then the
  follow-up as the page sends it (`continues`, no intent), scores only the
  follow-up's own records, fails it when it did not search again, and
  `checkNewImports` takes `earlier` (the ask's proposed URLs, by source key):
  a repeat is a miss. v is Roger's pinwheel ask with his follow-up words;
  scored as k is (up to 3, at least 1, distinct) plus "yeast" or "baking
  powder" in each pick's ingredient lines (a dough made, not bought).
- **curator-drive** `SKILL.md`: a follow-up to an online ask searches again
  and is judged as an online run, none of the earlier picks repeated.

**Decisions**

- **Dd1 — Which follow-ups search again.** Db2 stands for every follow-up
  but one: no intent (or `auto`) on a conversation whose deciding run — the
  first, walking up, that took an intent of its own — searched online (not
  fallen back, not a compound ask's parts). Roger's own chain (an online ask,
  then a pre-57d loop follow-up) counts as online. `any` keeps the loop, so
  "import the first one" can still be asked of the loop by name. A
  follow-up to an online run is one new search, never split into parts
  (`runAsked` returns early; 57a reworks splitting).
- **Dd2 — The dish.** The earlier dish unless the read names one whose
  **head noun** (`dishHead`: its last content word before any "with …",
  de-pluralised) is not a word of the earlier dish **and** is a word the
  follow-up says ("pizza rolls instead", "calzones instead" after "pizza
  dough pinwheels"). Review 4: comparing any shared word kept "pizza
  dough pinwheels" for "pizza rolls instead". A read that rephrases or
  narrows it ("pizza dough", "homemade dough", "spinach pinwheels") keeps
  the earlier one; a dish the follow-up never names is the model's drift
  and is not taken. A new dish drops the earlier constraints.
- **Dd3 — The count.** The follow-up's own number ("2 more", "five more",
  "4 recipes"; `followUpCount` adds "N more/others" to `askedCount`, only
  where a recipe noun, a joining word — "like", "please", "with" … — or
  nothing follows: review 2, "one more vegetable" and "two different
  cheeses" count nothing); else the read's count when it differs from the
  earlier one and the follow-up says that number as digits or a word
  (`saysCount`: review 1, "only 2 please", "just two"); else the earlier
  run's, else the read's.
- **Dd4 — The constraints.** The read's (up to 4, the follow-up's wishes
  first by the prompt), then every earlier constraint it left out, at most
  6 — unless the follow-up sets them aside in words the code reads
  (`liftsEarlier`, kept tight: "instead", "rather than", "not … anymore",
  "forget"; review 3): then only the read's ("something vegetarian
  instead" after "filling includes pepperoni"). A read that failed sets
  nothing aside. **Roger to confirm:** any other way of lifting one
  ("dairy is fine now") is not read: code keeps the earlier ones, since
  qwen dropping one is the likelier failure; ask afresh to drop one.
- **Dd5 — What is left out.** Every page the conversation was shown: each
  online run's `proposed` (url and the redirect it read) and every held
  `recipe_import` in the transcript (a loop follow-up's too) — picked,
  imported or skipped. A page an earlier run read but did not pick may come
  back if it now fits (it was never shown). Review 5: only the held imports
  of the runs the conversation walked (`OnlineFollowUp.jobs`, newest down
  to its first online ask) — a loop run from before an online ask asked
  by name is another conversation's.
- **Dd6 — Call ids count on.** A follow-up's transcript holds the earlier
  runs' `call_plan_<n>`; a plan restarting at 1 would collide (the review,
  `heldCalls`' dedupe and 53b's approval all find a call by id).
- **Dd7 — Self-approval.** As a first search's, behind the same switch; the
  curator only ever approves its own run's calls (53b's rule), so an earlier
  run's preferred pick that waits keeps waiting.
- **Dd8 — A run that stored no result** (failed or cancelled; review 6).
  Its intent is its transcript's start record's (the settled one, guessed
  or asked), else its spec's by name (not `auto`). So a follow-up to an
  online ask that stopped still searches again (with no read to carry: the
  model reads the earlier ask alone), and Roger's complaint can't come
  back through a stopped first run.
- **Dd9 — A card claims every spelling of its page** (review 5).
  `/curator`'s cards match held imports by `shownKey` (`sourceUrlKey`,
  moved to its own light module `common/util/sourceUrlKey.ts` so a client
  component can key as the server does; `roundupPage.ts` re-exports it),
  not the exact URL: a loop follow-up's `?utm=…` spelling of a pick is
  that pick's card's, never the generic panel's. The card shows a pending
  call first (its exact URL before another spelling); deciding the card
  skips its other pending spellings in the same Save — one page, one
  decision, nothing left waiting unseen.

**Tests** (stand-in model only): `test/curatorOnlineFollow.test.ts` (new —
routing, `onlineChain` over crafted job metas, the merged read, the
transcript helpers, the answer, and three runs end to end through
`runAgentJob`: a follow-up that searches again with a new selection and its
own held imports, a follow-up to that follow-up leaving out both, and a
follow-up to an organize run / one asking `any` staying in the loop; plus
`startAgentRun` taking `online` and refusing `plan` with a `runId`);
`test/curatorAutoApprove.test.ts` (53b's "never on a follow-up" became: a
follow-up's new search approves its own preferred pick, the earlier run's
waits; a follow-up asking `any` approves nothing); `test/curatorCases.test.ts`
(case v pinned, `follow` parsed, `earlier` scored);
`playwright/tests/curator-intents.spec.ts` ("57d: a follow-up to an online
run searched again", stubbed: new cards with links and meets, the earlier
picks shown before, no generic panel, Import and Skip through the review).

**Review fixes** (six findings, each with a unit test on a stand-in):
the follow-up's own number in the read (1, Dd3), "N more" only before a
recipe noun or nothing (2, Dd3), "…instead" sets the earlier constraints
aside (3, Dd4), the dish by its head noun (4, Dd2), cards matched by page
key and held imports kept to the conversation's runs (5, Dd5, Dd9), and a
run with no stored result read by its transcript or spec (6, Dd8). Tests:
`curatorOnlineFollow.test.ts` (counts, lifts, heads, `onlineChain`'s
`jobs` and stopped runs, `heldImportsIn` by job) and
`curatorResultCards.test.tsx` (`importCallsFor`, `cardCallIds` claiming a
`?utm=` spelling, a card's Import skipping its pending duplicate).

**Gates run locally:** none (D7: MemAvailable 1.2–2 GB). A `tsx` check of
the pure readers (`mergeFollowRead`, `followUpCount`, `followSubject`,
`mergeShown`) gave the values the tests pin. CI is the gate.

**Traps**

- `heldCalls` keeps the first call of an id and drops the rest: a second
  plan run in one conversation that restarts `call_plan_1` silently loses
  its held calls from the review (Dd6).
- `sourceUrlKey` drops the port, so loopback test pages on several ports
  key by their path alone: give each site's page its own path.

## w03 — The curator cases on qwen3.5:9b

After 57a–57d merge: cases v, u, u2, s, s2, r and t, plus g and h, on
qwen3.5:9b in a GPU window agreed with the transcription session, on a scratch clone of
the content repo. Each miss becomes a case and a fix.

### Results

Run on main `b0fb08c3`, scratch clone `e9f34a56`, qwen3.5:9b, in a shared
GPU window from the transcription session (transcription held; the model unloaded after,
VRAM 939 MiB). **16/18.** The runner stopped once before s's second run,
when VRAM outside Ollama crept to 2,078 MiB (over the check's 2,048; the
desktop, not transcription), and was resumed. Seconds per run:

| Case | Run 1 | Run 2 | Result |
| ---- | ----- | ----- | ------ |
| v    | 96    | 70    | 0/2    |
| u    | 8     | 7     | 2/2    |
| u2   | 0     | 0     | 2/2    |
| s    | 145   | 112   | 2/2    |
| s2   | 107   | 112   | 2/2    |
| r    | 0     | 0     | 2/2    |
| t    | 61    | 49    | 2/2    |
| g    | 66    | 53    | 2/2    |
| h    | 115   | 92    | 2/2    |

u2 and r make no model call. Script `$CLAUDE_JOB_DIR/tmp/57/w03/run-qwen.sh`,
results `runs-qwen.jsonl` beside it.

**v's miss** (both runs the same way; jobs `01M8VP8MDSCVY7XR5PQBCV296F` and
`01M8VPGK8W5HQ7MVKBSC5RPVFS`, their parents in `parentJob` of
`runs-qwen.jsonl`). The follow-up did what 57d built: it ran the online plan
again (`intent {id: "online", by: "follow-up"}`), left out the parent's
picks and read the wishes `["makes the pizza dough from scratch", "no
store-bought dough"]`. Then it held two: "Pizza Pinwheels with Homemade
Dough" (kayscleaneats.com, meets both) and "Pizza Pinwheels"
(therecipecritic.com, **meets neither**, shown "Misses …"). The scorer:
"Pizza Pinwheels: its ingredients name no “yeast” or “baking powder”". The
cause: a pick its own judge said misses every constraint is still proposed,
marked — 53e's honest "close" pick for a first search, but a follow-up
exists to add its wish, so such a pick answers it wrongly. The fix is 57e.

**v after 57e (2026-12-02, main `bc60abf3`): 2/2** (29 s and 26 s), in a
short slot the transcription session gave after its own run; the model was unloaded after
(VRAM 1,026 MiB). Both runs held only "Pizza Pinwheels with Homemade Dough"
and left out therecipecritic's "Pizza Pinwheels" as `unfit`, saying so in
the answer. With that, every w03 case passes.

## 57e — The w03 miss: a follow-up's picks meet its wish

w03's case v: a follow-up to an online ask held a page its own pick said
missed both of the follow-up's wishes. In a follow-up's search, a page is
proposed only if it meets every wish a follow-up added; the answer
says so when fewer fit than asked, and when none fits it holds nothing and
says what it read and why. A first search is unchanged.

### Results

**Built** (branch `agent/57e-follow-fits`, `controller/agent/intents/online.ts`):

- **The follow-up's wishes** (`wishes`, De1, De6): the constraints the
  follow-up added — Dd4's `added`, kept apart from the earlier run's by
  `mergeFollowRead` — and the wishes earlier follow-ups in the conversation
  added (`onlineChain` reads the newest run's `wishes` into `read.wishes`),
  among `must` (a wish for variety is no one page's). The outcome carries
  them as `wishes`, so the next follow-up carries them on.
- **The check** (`fitsWishes`, De2, De3), in step 7 before each proposal:
  the pick's pages, the backfill, a twin standing in for a failed dry run
  and a video read after all. A page that misses a wish is not proposed;
  it goes in the outcome's `unfit` (`{url, name, misses, judged?}`) and the
  run's steps say "Leaving out … : it misses “…”, which your follow-up
  asks for." The next page in order takes its place, if one fits. A page
  left out is never read again in the conversation: `onlineChain` gathers
  each run's `unfit` as `leftOut`, which step 4 leaves out beside `shown`
  (not counted among "the N shown before", and no card).
- **The answer** (`onlineAnswer`, De4, De7). Fewer: the heads-up says
  "Only 1 of the pages I read meets what your follow-up asks (“…”); I left
  out 1 that doesn't." in place of "I found 1 of the 3…", and a list
  "**Left out: not what your follow-up asks**" names each page with what it
  misses. None: the answer is that list, and the heads-up says it once —
  "None of the 2 pages I read meets what your follow-up asks (“…”), so I
  held nothing rather than a recipe that misses it." When a page that may
  have fit was left out by its import (a failed dry run, a taken slug on
  the CLI: `notImported`), neither "none" nor "only" is said: "I found 0 of
  the 3 …" stays, then "1 of the pages I read misses what your follow-up
  asks (“…”), so I left it out.", then the import's note. `/curator`
  draws the heads-up beside the cards, so the shortfall is seen there
  without opening the answer; the cards are unchanged. The held line's
  noun now goes with the count asked: "1 of 3 new “X” recipes" (it said
  "recipe").
- **curator-drive** `SKILL.md`: a follow-up holds only pages meeting its own
  wishes, so fewer (or none, said) is right, and a held pick marked
  "Misses" one of them is a miss.

**Decisions**

- **De1 — Whose wishes.** A follow-up's: the read's constraints the
  earlier run did not have (`added`), and those earlier follow-ups added
  (De6). The first ask's keep 53e's rule (a close pick offered, marked),
  also when a follow-up repeats one ("2 more" read with the first ask's
  "made in the oven" adds nothing). A first search, and a follow-up to it
  that adds none, is unchanged. A read that rephrases the first ask's wish
  ("uses potatoes" for "includes potatoes") makes it the follow-up's own,
  as Dd4 already does for the queries — so it binds strictly from then on.
- **De2 — A judged page** meets what the pick said, as `meetsOf` reads it
  (53g: an ingredient read in code is the page's lines, not the model's
  word). A page that misses one wish is left out (`judged`).
- **De3 — An unjudged page** (the backfill; a stand-in; a video; a pick the
  model returned with no `meets`) is proposed only when its own ingredient
  lines show every wish — each a one-word ingredient the code reads
  (`constraintIngredients`, Dg5) and `pageUses` finds in the lines (not the
  name). A wish the code can't read — case v's "makes the pizza dough from
  scratch" (a "dough" is something the recipe makes) and "no store-bought
  dough" (negated) — leaves every unjudged page out. Fewer picks beats a
  wrong one.
- **De4 — Fewer, or none, is said** with the wish named, and the pages
  left out listed with why. None holds nothing — never a fallback to the
  pages that miss.
- **De5 — A left-out page gives way to no twin.** A page set aside as the
  same dish (53e De1-2) stands in only for a failed dry run. A twin was
  never judged, so for a wish the code can't read it would be read only to
  be left out; for one it can, it might fit — a possible later step, not
  taken (the twin's read is outside the cap).
- **De6 — A wish binds the rest of the conversation** (review 1). A
  follow-up's wishes carry to every later follow-up (the newest run's
  `wishes`, matched to the constraints by their words), until one sets the
  earlier constraints aside — a new dish (Dd2) or "… instead" (Dd4,
  `liftsEarlier`). Without this, "2 more" after case v's follow-up read the
  wish as an earlier constraint, added nothing, and the 53e close pick came
  back. The pages a run left out (`unfit`) are left out of every later
  search in the conversation, as its `leftOut`: a page judged to miss the
  wish is not read again to be judged again. They are not "shown before"
  (no card, not in that count).
- **De7 — "None" and "only" only when true** (review 2). They are said only
  when every page left out was left out for a wish; a page whose import
  failed may have fit, so then the answer says how many miss the wish, and
  the import's own note says why the other went. The none case is said
  once, in the heads-up; the answer's body lists the pages and why.
- **Roger to confirm:** a follow-up shows fewer than asked — or none, with
  why — rather than a pick that misses its wish; and an unjudged page
  (backfill) fills in only when its ingredient lines show the wish, so a
  wish like "makes its own dough" is filled by the pick's judged pages
  alone. And (De1): a follow-up whose read rewords the first ask's wish
  ("uses potatoes" for "includes potatoes") makes it a strict wish — every
  pick must then meet it, where the first ask offered a close pick marked.

**Tests** (stand-in model only), `test/curatorOnlineFollow.test.ts`, "a
follow-up's picks meet its wish (57e)", each end to end through
`runAgentJob` on loopback pages: a follow-up whose pick judges one fit and
one total miss holds only the fit, lists the miss in `unfit` and the answer
names the shortfall; a backfill page whose lines don't show "includes
bacon" is left out, and one whose lines do is held; none fits — nothing
held, the answer lists what it read and why; a first search with a pick
that misses still holds it marked, as does a follow-up ("2 more") that only
repeats the earlier wish. Review fixes: a follow-up's wish still binds
"2 more" after it, and the page it left out is never read again (end to
end, plus `onlineChain`'s `read.wishes` and `leftOut`, and
`mergeFollowRead` carrying, rewording and setting aside a wish); a fitting
page whose dry run fails turns "none meets" into "1 of the pages I read
misses …" (`notImported`); the none case said once; "1 of 3 new “pulled
pork” recipes". 57d's end-to-end test now has its second pick
meet the wish (the miss is pinned by 57e's). Case v and its scorer are
unchanged (`curator-cases.json`, `curatorCases.test.ts`).

**Gates run locally:** none (D7: MemAvailable 1.9–5.0 GB). A `tsx` check
of `onlineAnswer` printed the wording the tests pin. CI is the gate.

## Close-out

**Merged 2026-12-02**, in this order: skeleton #415, 57c #416, 57d #417,
57a #418, 57b #419. Main is `b0fb08c3`. 57d ran first because Roger's
pinwheel follow-up showed the flow he uses most at its worst; 57c ran
beside it, then 57a, then 57b on 57a's branch.

**Reviews.** Every phase had a read-only review agent before it pushed, and
each found real bugs:

- 57c: a long suggested name refused on an unchanged Save, a new plan
  taking an existing plan's name (Dc6), Escape during a save, invisible
  characters as a name.
- 57d: a follow-up's own count ignored ("only 2 please"), ordinary text
  read as a count, "instead" not lifting a wish, a shared word keeping the
  old dish, held URL variants falling to the generic panel, a failed online
  ask not counting as online.
- 57a: multi-line asks that worked before holding nothing ("Import these:"
  over addresses, a tagging list), so Da10's list and loop rules; the
  unread note card dropped; one line splitting past `PARTS_MAX`.
- 57b: the page's "nothing is written" wording, a re-picked page a part
  could import twice, dropped picks not logged.

**CI caught two more.** A TS7022 in `onlineChain`'s loop (57d), and a
date-dependent test: the local prompt carries the weekday, and on a
Wednesday it came to 3,501 tokens against a 3,500 budget, so main failed
that day too (57c's Traps; the budget is now 3,550, measured on a
Wednesday).

**The 57a baseline** (`curator-idle-e2e.png`) was taken from CI's own
render, since the heavy slot was held for the transcription session's landing: CI runs
the same pinned Playwright image as the Docker regen, and its diff showed
only the new hint.

**Workers past ~300k tokens** (57d at 439k, 57a at 340k) handed off to
fresh finishers with a findings file, as in epic 56.

**Workstation.** `pnpm workstation update` ran through the heavy slot once
the transcription session cleared it (one build withdrawn while the slot was congested),
and again after 57e (#421); `BUILT_FROM` is `bc60abf3` and `/api/health`
answers 200. No
`indexVersion` change, so no reindex. The Pi is undeployed for epics
52–57 (Roger's).

**w03** ran in the transcription session's overnight GPU window: 16/18, every case 2/2
but v (0/2, a follow-up pick that missed its wish). 57e (#421, reviewed:
a follow-up to a follow-up had stopped enforcing the middle wish, fixed as
De6) fixed it, and v passed 2/2 on `bc60abf3`. Script
`$CLAUDE_JOB_DIR/tmp/57/w03/run-qwen.sh` on the 55 w03 scratch clone
(`e9f34a56`, clean before and after).

**Confirm page:** https://claude.ai/artifact/F1ip4F3gAwUVkdmqazCMQg (14
rows, the real choices only: d01–d02, a01–a05, b01–b02, e01–e02, c01–c03;
version 2 added 57e and the w03 results). Source:
`orchestrator/confirm-57.html`.

**Roger's answers (2026-12-03 UTC): all 14 OK.** One note, on d01 (a
follow-up can't take back an earlier wish in its own words): "Maybe we put
"wishes" as a defined construct that the user can fill and model can propose
changes to, such that we can adapt to flexible language but let the user
know what the result is clearly?" That is epic 58's 58d (wish chips); see
`agent-epic-58.md`.
