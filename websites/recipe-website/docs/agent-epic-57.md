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

## Close-out

(Orchestrator: merges, reruns, workstation, Roger to confirm.)
