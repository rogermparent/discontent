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

## 60c — Kind weights (59 a03)

## Close-out
