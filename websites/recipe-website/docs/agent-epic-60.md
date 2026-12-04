# Epic 60 — Roger's answers on the epic 59 confirm page

> **This is the durable source of truth for epic 60.** Read it, and
> `agent-epic-59.md`, before touching the whole-day planner's defaults and
> leftover cap (`common/util/planDays.ts`, `intents/planDays.ts`, Settings ›
> My days), how an online search reads its wishes (`controller/agent/wishes.ts`),
> or plain-name kinds and their weights (`common/util/nutritionPlainNames.ts`,
> the nutrition bank). The orchestrator updates the roadmap **Status**
> column and the **Now** line. Workers add their phase's **Results** and
> **Traps** under their own headings, with decision amendments numbered by
> phase letter (`Da1`, `Db1`, `Dc1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** started 2026-12-04. 60a and 60b run first; 60c follows.

## Context

On 2026-12-04 Roger answered epic 59's confirm page
(https://claude.ai/artifact/4fEcLF9QEC1vUTcpLuyGCb, 21 rows, all OK). Two
rows carry a note, and four rows asked a question:

| 59 row | Answer          | Roger's words / the question                                                                                                                                                           | Phase |
| ------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| a03    | OK + note       | "It's fine to keep that by default but we should probably allow for overriding weights with variants" (a choice changes what 100 g holds, not what one weighs; 59's Da2)               | 60c   |
| c01    | OK + note       | "This is a fine default but probably should be able to configure it" (a cook feeds two meals, or three when its recipe makes three meals' servings; 59's Dc1/Dc9)                      | 60a   |
| c04    | OK (a question) | Should a dinners-only plan aim at a share of the default, about 600–800 kcal a dinner? Yes.                                                                                            | 60a   |
| k01    | OK (a question) | Should an ingredient the ask says to _use_ ("ones that use potatoes") be a must, so the answer says "2 of 3", as a follow-up's own wish already is (57e)? The coating stays nice. Yes. | 60b   |
| b05    | OK (a question) | Whole-batch page labels stay as the page publishes them.                                                                                                                               | —     |
| b06    | OK (a question) | The 52 pages whose sites refused the backfill are left; no retry.                                                                                                                      | —     |

Every other row stays as built.

## Roadmap

| Phase | Branch                       | Size | Status | What                                                                                                              |
| ----- | ---------------------------- | ---- | ------ | ----------------------------------------------------------------------------------------------------------------- |
| 60a   | `agent/60a-planner-settings` | M    | 🟡     | A dinners-only plan's 600–800 kcal a dinner (c04); how many meals one cook feeds, in My days and the ask (c01).   |
| 60b   | `agent/60b-use-is-must`      | S–M  | 🟡     | "Ones that use X" in an ask is a must; "I'd like to use X" stays nice (k01).                                      |
| 60c   | `agent/60c-kind-weights`     | S–M  | 📝     | A plain name's kind can carry its own piece and cup weights (a03).                                                |
| w03   | —                            | —    | 📝     | After the merges: qwen3.5:9b on k ×3, the new plan cases and w6/w7, in a GPU window from the transcription session; Claude ≤ $1. |

Order: **60a ∥ 60b** → **60c** → the workstation update, w03, the
close-out.

## Decisions

- **D1 — every held write stays held until a click** (56's D2).
- **D2 — defaults stay as built; each note adds a way to change them**
  (a03, c01): nothing moves for someone who sets nothing, except the two
  answered questions (c04, k01).
- **D3 — no new MCP tool** (59 / 45); no `indexVersion` bump unless a
  phase shows it needs one.

## 60a — The planner (59 c01, c04)

## 60b — "Ones that use X" (59 k01)

### Results

- **The reading** (`controller/agent/wishes.ts`: `boundSpans`,
  `boundInAsk`, `askBoundMust`), run in code after the read, beside 58h's
  `nutrientNumbersMust` (online `readAsk` only). A wish read from the ask
  (`by: "ask"`, nice) becomes **must** when every one of its own words
  lies in a span the ask attaches to the recipe:
  - "ones / recipes that (also) use / have / include / contain / feature /
    call for X", "that are made with / based on X";
  - "made / cooked / baked / prepared with / from / using X";
  - "with X" — never after "serve / pair / go / help me / along / well" nor
    before "my / our / friends / family / kids …";
  - "using X" when it is the dish's ("croquettes using leftover turkey") —
    never after "in / of / about / try / like / love / prefer / consider"
    ("I'm also interested in using saltine crumbs");
  - "X-based" (the X).

  Each list goes on by commas, "and", "or" and "plus" to the end of its
  sentence (or a "but"), and stops at a relative clause ("with tomato
  sauce that are quick"), a part that starts a new clause or names
  examples ("I'd …", "we …", "it …", "if …", "ones that …", "with …",
  "like …", "such as …", "something …") or holds a hedge. A trigger with a
  hedge before it in its clause ("maybe with X", "ideally ones that use X")
  binds nothing, nor a part with one ("with X if possible", "…, X would be
  a bonus", "with nuts or not"); a part that is only a hedge ("…, if you
  have any", "…, optional") takes the item before it too. `with` binds
  nothing before "or without" or "a side of". The list is read into groups
  (`boundLists`): each "and" item, its "or" alternatives one group; a list
  ending ", or X" (or "A, B or C" with no "and") is one group (Db9).
  Matching folds, drops framing words ("uses", "includes", "the", "or",
  "either", 2-letter words) and stems plurals (potatoes = potato), so
  qwen's "potatoes" and Claude's "includes potato" both match the ask's
  "potatoes". A wish is bound when its words lie in the groups it touches,
  it covers each touched group whole (every alternative), and no touched
  item is about the set.

- **Case k**: qwen3.5:9b's read ("bechamel or roux gravy", "potatoes",
  "saltine crumbs coating") now gives the gravy and the potatoes **must**,
  the coating nice; Claude's ("uses bechamel or roux gravy", "includes
  potatoes", …) the same. The run then holds only picks meeting both and
  says "2 of 3" with the rest under **Left out: misses what you asked for**
  (58d/57e's machinery, unchanged). The chips show the two Must toggles on,
  `by: "ask"`; nothing on the card is new, so no Playwright.
- **Replaying 59's three k runs** (`tmp/59/w03/runs-qwen-59.jsonl`) by
  their judged meets: run 1 would hold 1 (Williams-Sonoma's Turkey
  Croquettes; cheaprecipeblog's missed the gravy, food.com's the potato),
  runs 2–3 would hold 1 (cheaprecipeblog's; food.com's misses the potato)
  — before 60b they held 3, 2 and 2 with misses. The reads go on looking
  for more potato pages (56e's `fitting`), so a night with more of them
  gives more; the orchestrator's w03 rerun measures it.
- **Case x** ("Find 3 recipes that use leftover chili as an ingredient,
  like chili mac …") reads its one wish as must too; the examples after
  "like" are no part of it. Its pin holds as before (every pick meets it).
- **Case k's `good` note** says the musts and "2 of 3"; `mustUse:
["potato"]` and `minCount: 1` stay. No case k2 (Db6).
- **Tests** (stand-in model only):
  - `curatorWishes.test.ts` "60b (Db1–Db3)": both k sentences on both
    reads (variety nice), 19 asks positive and negative, chips by
    `you` / Settings / default / follow-up / a dropped one untouched (and a
    chip unticked stays nice), a first search's must carried down a
    follow-up and lifted by "… instead", a nutrient number still must.
  - `curatorOnlinePicks.test.ts` "60b (Db1)": k's ask with a judge that
    says all three pages meet the gravy and potatoes — the Diner Style
    page's lines name no potato, so it is left out, two held, "2 of 3",
    "Left out", "Only 2 of the pages I read meet what you asked for
    (“bechamel or roux gravy”, “potatoes”)"; and the same run with the
    potatoes chip the person's, nice (`by: "you"`, given): all three held,
    the Diner Style one marked with its miss.
  - `curatorWishes.test.ts` "60b review (Db9–Db11)": 25 more — a choice
    ("beans or lentils", "either beef or turkey", "pumpkin, cinnamon, or
    nutmeg", k's "bechamel" alone), "with or without", "or not", "if you
    have any", "optional", "a side of", "that are quick", "mix-ins" and
    "methods" alone in k, and a 57a ":" list.
  - The 53e–56e k pins run `NICE_ASK` (Db7), but two run `ASK` with the
    must shape (review): 56e's read budget (the reads go as far as
    before, the judge's three potato picks held) and the Laylita stand-in
    (the Noshery's dry run fails; Laylita, unjudged, can't show the roux
    or the potatoes and is left out — Db4).
- **Gates run locally: none** — MemAvailable was 1.2–2.6 GB all session,
  under the 6 GB floor. The reading was checked with `tsx` on the cases
  above (all as pinned); CI runs typecheck, vitest and the shards.

### Decisions

- **Db1 — what the ask attaches to the recipe is a must**, read in code
  after the model's read, only for a first search's `by: "ask"` wishes
  (Roger's 59 k01: yes). A wish matches a span when every one of its own
  words is in it; a paraphrase with a word the ask lacks stays nice
  (conservative: a must the ask didn't say would drop good pages).
- **Db2 — a preference stays nice**: "I'm (also) interested in using X",
  "I'd like to try X", "thinking of using X", and anything hedged
  ("maybe", "ideally", "preferably", "bonus", "if possible", "would be
  nice", "optional"). "I'm interested in ones that use X" is a must: the
  "ones that use" attaches X to the recipe, whatever leads the clause.
- **Db3 — a variety wish stays nice** ("a variety of different mix ins
  and methods": 53e's `asksForVariety`, passed as `aboutTheSet`). It is
  about the set; 53e's De2 already keeps it out of each pick's checks and
  the chips show it nice. Review: read on the wish's words and on the list
  item it matched, so a read of "mix-ins" or "methods" alone stays nice.
- **Db4 — "a bechamel or roux gravy" is a must, judged as the judge
  judges it** (the brief's recommendation). It is no ingredient line the
  code can read (`constraintIngredients` is none), so a page the judge
  never saw (a backfill, a stand-in) is left out for it ("its page doesn't
  show"), as a follow-up's unreadable wish already is (57e).
- **Db5 — follow-ups keep 57e**: a follow-up reads no first-ask words
  again; a first search's must carries down through 57e's earlier wishes
  (`read.wishes`), and "… instead" or a new dish lifts it as before. A
  run from before 60b keeps its stored nice (no re-reading; Dh1 re-reads
  nutrient numbers only).
- **Db6 — no case k2.** k already holds the "I'm also interested in using
  saltine crumbs" sentence, so a real run of k tests both sides; the
  reading is pinned by unit tests instead of a GPU run.
- **Db7 — the 53e–56e pins run k in a preference's words** (`NICE_ASK`:
  "I'm interested in a bechamel or roux gravy, potatoes, …"): they pin
  weighing nice wishes (close picks marked with their misses), which 60b
  no longer does for Roger's own words; 60b's own pins run `ASK`.
- **Db8 — "with X" binds** (the brief lists it): "2 pulled pork recipes
  with cheese in the slow cooker" now makes both wishes must;
  "Thanksgiving croquettes with potatoes and a saltine coating, no dairy"
  makes the potatoes and "no dairy" must (the coating too when the read
  says "saltine coating"; "saltine crumb coating" has a word the ask
  lacks).
- **Db9 — an "or" is a choice, never an "and"** (review): a wish that
  names only some alternatives of a group stays nice — "beans" of "soups
  with beans or lentils", "beef" of "either beef or turkey", "pumpkin" of
  "pumpkin, cinnamon, or nutmeg", "bechamel" or "roux gravy" alone of k's
  "a bechamel or roux gravy" — since the ask lets a recipe have the other.
  The whole choice in one wish ("beans or lentils") may be must, as k's
  "bechamel or roux gravy" is; the judge then judges the choice. A comma
  list ending ", or X", or "A, B or C" with no "and" in it, is one choice
  (conservative: an ambiguous list gives fewer musts).
- **Db10 — a hedge after its item counts** (review): "with or without
  X" and "with X or not" bind nothing; a part that is only a hedge ("if
  you have any", "if you like", "optional") unbinds the item before it.
  "With a side of X" binds nothing (a side dish, not the recipe's), and a
  relative clause ends a list ("with tomato sauce that are quick").
- **Db11 — a 57a ":" list binds nothing**: "soups that use:\n- white
  beans\n- kale" is read line by line (each line its own sentence), so
  its items stay nice. Low risk (57a splits such a list into one ask, and
  the model's read still weighs them); left as is.

### Roger to confirm

- **k01** — "ones that use a bechamel or roux gravy, potatoes, …" makes the
  gravy and the potatoes must, "I'm also interested in using saltine
  crumbs for the coating" stays nice, the variety stays the set's. OK?
- **Db4** — the gravy as a must: replaying 59's qwen runs, k would hold 1
  of 3 on a night like that (two of the potato pages missed the gravy by
  the judge). Keep the gravy must, or make only the potatoes must (an
  ingredient line the code can check)?
- **Db8** — "with X" counts as attaching ("pulled pork with cheese", "soup
  with white beans"). Too broad, or right?
- **Db2** — "I'd like ones that use X" is a must (the "ones that use"
  decides), "I'd like to try X" is not. Right line?
- **Db9** — an "or" is a choice: "beans" alone of "soups with beans or
  lentils" stays nice, "beans or lentils" as one wish is must; "pumpkin,
  cinnamon or nutmeg" reads as one choice. OK?

## 60c — Kind weights (59 a03)

## Close-out
