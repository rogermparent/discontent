// @vitest-environment node
//
// R34 (71g): how much of the curator's work was kept, changed or skipped.
// Counted from the decisions a review writes, by month and kind, in a small
// file that outlives the runs. Made-up runs only: no model, no network.

import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  HeldCall,
  HeldDecision,
} from "../websites/recipe-website/editor/controller/agent/held";
import { recordDecisions } from "../websites/recipe-website/editor/controller/agent/reviewStore";
import {
  TRACK_RECORD_FILE,
  noteTrackRecord,
  readTrackRecord,
  recordVerdicts,
} from "../websites/recipe-website/editor/controller/agent/trackRecord";
import {
  asideWords,
  countWords,
  monthCounts,
  recordByKind,
  recordSentence,
  sumCounts,
} from "../websites/recipe-website/editor/controller/agent/trackRecordWords";
import {
  metaPath,
  newJobMeta,
  writeJobMeta,
} from "../websites/recipe-website/editor/controller/jobs/store";

const RUN = "01KCQ0000000000000000000A1";
const LATER = "01KCQ0000000000000000000B2";
const NOV = new Date(2026, 10, 20, 12).getTime();
const DEC = new Date(2026, 11, 20, 12).getTime();

const call = (
  id: string,
  tool: string,
  input: unknown = {},
  held: Partial<HeldCall["held"]> = {},
  job = RUN,
): HeldCall => ({
  id,
  job,
  tool,
  input,
  held: { summary: id, ...held } as unknown as HeldCall["held"],
  t: "2026-12-20T12:00:00.000Z",
});
const applied = (patch: Partial<HeldDecision> = {}): HeldDecision => ({
  state: "applied",
  at: DEC,
  ...patch,
});
const skipped = (at = DEC): HeldDecision => ({ state: "discarded", at });

const verdicts = (calls: HeldCall[], decisions: Record<string, HeldDecision>) =>
  Object.fromEntries(
    recordVerdicts(calls, new Map(Object.entries(decisions))).map((each) => [
      each.key.split(":")[1],
      each.verdict,
    ]),
  );

describe("what each decision counts as", () => {
  it("kept as held, changed first, skipped, on its own, not saved", () => {
    const tag = { add: ["a", "b"], term: "quick" };
    const plan = { group: { name: "Week of dinners" }, items: [] };
    expect(
      verdicts(
        [
          call("kept", "recipe_import"),
          call("as", "recipe_import"),
          call("moved", "recipe_import"),
          call("skipped", "recipe_import"),
          call("own", "recipe_import"),
          call("failed", "recipe_import"),
          call("queued", "recipe_import"),
          call("open", "recipe_import"),
          call("tags", "term_assign", tag),
          call("fewer", "term_assign", tag),
          call("plan", "group_create", plan),
          call("named", "group_create", plan),
        ],
        {
          kept: applied(),
          as: applied({ chosen: "slug", input: {} } as Partial<HeldDecision>),
          moved: applied({ input: {}, renamedFrom: "pie" }),
          skipped: skipped(),
          own: applied({ auto: {} } as unknown as Partial<HeldDecision>),
          failed: { state: "failed", at: DEC },
          queued: { state: "queued", at: DEC },
          tags: applied({ input: { ...tag } }),
          fewer: applied({ input: { ...tag, add: ["a"] } }),
          plan: applied({ input: { ...plan, slug: "week" } }),
          named: applied({ input: { ...plan, group: { name: "Ours" } } }),
        },
      ),
    ).toEqual({
      kept: "kept",
      as: "changed",
      moved: "kept",
      skipped: "skipped",
      own: "auto",
      failed: "failed",
      queued: undefined,
      open: undefined,
      tags: "kept",
      fewer: "changed",
      plan: "kept",
      named: "changed",
    });
  });

  it("counts Replace and Save as new as one change", () => {
    const calls = [
      call("replace", "group_set_items"),
      call("new", "group_create", {}, { alternativeTo: "replace" }),
    ];
    expect(verdicts(calls, { replace: applied(), new: skipped() })).toEqual({
      replace: "kept",
      new: undefined,
    });
    expect(verdicts(calls, { replace: skipped(), new: applied() })).toEqual({
      replace: undefined,
      new: "changed",
    });
    /* One turned down while the other still waits is not decided. */
    expect(verdicts(calls, { replace: skipped() })).toEqual({
      replace: undefined,
      new: undefined,
    });
    expect(
      Object.values(
        verdicts(calls, { replace: skipped(), new: skipped() }),
      ).filter(Boolean),
    ).toEqual(["skipped"]);
  });

  it("counts a plan's versions as one change", () => {
    const calls = [
      call("first", "group_create"),
      call(
        "again",
        "group_create",
        {},
        { supersedes: { job: RUN, call: "first" } },
        LATER,
      ),
    ];
    expect(verdicts(calls, { first: skipped(), again: applied() })).toEqual({
      first: undefined,
      again: "kept",
    });
  });
});

describe("the record kept", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "curator-record-"));
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  /** A finished run on disk, holding `calls`. */
  async function run(id: string, calls: HeldCall[], at = DEC): Promise<void> {
    await writeJobMeta(dir, {
      ...newJobMeta(
        id,
        { kind: "agent", label: "x", spec: { kind: "agent" } } as never,
        at,
      ),
      status: "done",
      endedAt: at,
    });
    const t = new Date(at).toISOString();
    const records = [
      {
        type: "message",
        job: id,
        t,
        message: {
          role: "assistant",
          text: "",
          toolCalls: calls.map((each) => ({
            id: each.id,
            name: each.tool,
            input: each.input,
          })),
        },
      },
      ...calls.map((each) => ({
        type: "message",
        job: id,
        t,
        message: {
          role: "tool",
          toolCallId: each.id,
          name: each.tool,
          content: "held",
          held: each.held,
        },
      })),
    ];
    await writeFile(
      metaPath(dir, id).replace(/[^/]+$/, `${id}.transcript.jsonl`),
      records.map((record) => JSON.stringify(record)).join("\n") + "\n",
    );
  }

  const all = async () =>
    sumCounts((await readTrackRecord(dir)).months.map(monthCounts));

  it("starts from the runs kept, and counts each change once", async () => {
    const old = [call("o1", "recipe_import"), call("o2", "term_assign")];
    const calls = [
      call("n1", "group_create", {}, {}, LATER),
      call("n2", "shopping_add", {}, {}, LATER),
    ];
    await run(RUN, old, NOV);
    await run(LATER, calls);
    await recordDecisions(dir, RUN, {
      o1: applied({ at: NOV }),
      o2: skipped(NOV),
    });
    /* Before anything is written, it is read off the runs. */
    expect(await all()).toEqual({ kept: 1, skipped: 1 });
    expect(await readdir(dir)).not.toContain(TRACK_RECORD_FILE);

    await recordDecisions(dir, LATER, { n1: applied() });
    await noteTrackRecord(dir, calls);
    await noteTrackRecord(dir, calls);
    await recordDecisions(dir, LATER, { n2: { state: "failed", at: DEC } });
    await noteTrackRecord(dir, calls);
    expect(await all()).toEqual({ kept: 2, skipped: 1, failed: 1 });
    /* Tried again and saved: it moves. */
    await recordDecisions(dir, LATER, { n2: applied() });
    await noteTrackRecord(dir, calls);

    const record = await readTrackRecord(dir);
    expect(record.since).toBe("2026-11-20");
    expect(record.months).toEqual([
      {
        month: "2026-12",
        kinds: { plans: { kept: 1 }, shopping: { kept: 1 } },
      },
      {
        month: "2026-11",
        kinds: { recipes: { kept: 1 }, tags: { skipped: 1 } },
      },
    ]);
    /* No names, no words of an ask. */
    expect(await readFile(join(dir, TRACK_RECORD_FILE), "utf8")).not.toContain(
      "summary",
    );
  });

  it("outlives the runs it counted", async () => {
    const old = [call("o1", "recipe_import")];
    await run(RUN, old, NOV);
    await recordDecisions(dir, RUN, { o1: applied({ at: NOV }) });
    await noteTrackRecord(dir, old);
    for (const name of await readdir(dir)) {
      if (name.startsWith(RUN)) await rm(join(dir, name), { recursive: true });
    }
    /* A follow-up's transcript still holds the pruned run's calls. */
    const next = call("n1", "recipe_import", {}, {}, LATER);
    await run(LATER, [next]);
    await recordDecisions(dir, LATER, { n1: skipped() });
    await noteTrackRecord(dir, [...old, next]);
    expect(await all()).toEqual({ kept: 1, skipped: 1 });
  });

  it("loses nothing when several Saves land at once", async () => {
    const calls = Array.from({ length: 12 }, (_, i) =>
      call(`c${i}`, "recipe_import"),
    );
    await run(RUN, calls);
    await recordDecisions(
      dir,
      RUN,
      Object.fromEntries(calls.map((each) => [each.id, applied()])),
    );
    await Promise.all(calls.map((each) => noteTrackRecord(dir, [each])));
    expect(await all()).toEqual({ kept: 12 });
  });

  it("sets an unreadable file aside, and never fails a Save", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const calls = [call("c", "recipe_import")];
    await run(RUN, calls);
    await recordDecisions(dir, RUN, { c: applied() });
    await writeFile(join(dir, TRACK_RECORD_FILE), "{ half");
    expect(await all()).toEqual({ kept: 1 });
    await noteTrackRecord(dir, calls);
    expect(await all()).toEqual({ kept: 1 });
    const aside = (await readdir(dir)).find((name) =>
      name.startsWith("curator-record.corrupt-"),
    );
    expect(await readFile(join(dir, aside!), "utf8")).toBe("{ half");

    /* Not writable at all: warned, not thrown. */
    await rm(join(dir, TRACK_RECORD_FILE));
    await mkdir(join(dir, TRACK_RECORD_FILE));
    await writeFile(join(dir, TRACK_RECORD_FILE, "x"), "");
    warn.mockClear();
    await expect(noteTrackRecord(dir, calls)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });
});

describe("in words", () => {
  it.each([
    [{}, "You have not decided on any of the curator's changes yet."],
    [{ kept: 1 }, "You kept the one change the curator offered."],
    [{ kept: 2 }, "You kept both changes the curator offered."],
    [{ kept: 7 }, "You kept all 7 changes the curator offered."],
    [
      { kept: 30, changed: 4, skipped: 8 },
      "You kept 30 of the 42 changes the curator offered, changed 4 first and skipped 8.",
    ],
    [
      { kept: 3, skipped: 1 },
      "You kept 3 of the 4 changes the curator offered and skipped 1.",
    ],
    [
      { skipped: 2 },
      "You kept none of the 2 changes the curator offered and skipped 2.",
    ],
  ])("%j", (counts, words) => {
    expect(recordSentence(counts)).toBe(words);
  });

  it("each kind's numbers, and what stands beside them", () => {
    expect(countWords({ kept: 3, skipped: 1 })).toBe("Kept 3, skipped 1");
    expect(asideWords({ kept: 3 })).toBeUndefined();
    expect(asideWords({ auto: 1, failed: 2 })).toBe(
      "It imported 1 recipe on its own, from the sites you prefer. 2 could not be saved.",
    );
    expect(
      recordByKind({
        months: [
          { month: "2026-12", kinds: { tags: { kept: 1 } } },
          { month: "2026-11", kinds: { tags: { kept: 2 }, plans: {} } },
        ],
      }),
    ).toEqual([{ kind: "tags", counts: { kept: 3 } }]);
  });
});
