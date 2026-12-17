// @vitest-environment node
//
// 65h: the installed app's icon badge asks how many held changes wait on
// the person — `GET /api/agent/waiting/count`, counted without building
// `/curator`'s "Waiting on you" list (65e). The count must be the list's
// own `pending` however the calls stand: decided or not, a live run's, a
// replace with its "Save as a new plan" (one row), a plan planned again
// (its newer version alone while it waits, the older once it is decided),
// a follow-up's conversation counted once, and a pruned run's calls
// expired. The runs are planted as job records and transcripts in the
// shapes the loop and the intents write — no model, no web.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { unlink } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import { auth } from "./stub_auth.js";
import {
  addTokenToUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";
import {
  metaPath,
  newJobMeta,
  transcriptPath,
  writeJobMeta,
  type JobMeta,
} from "../websites/recipe-website/editor/controller/jobs/store";
import { recordDecisions } from "../websites/recipe-website/editor/controller/agent/reviewStore";
import { curatorWaiting } from "../websites/recipe-website/editor/controller/agent/waiting";
import {
  curatorWaitingCount,
  waitingRows,
} from "../websites/recipe-website/editor/controller/agent/waitingCount";

const { GET: countRoute } =
  await import("../websites/recipe-website/editor/src/app/api/agent/waiting/count/route");

const EDITOR = "admin@nextmail.com";
const HOUR = 60 * 60_000;

/* ULIDs, oldest to newest by their time part. */
const OLD = "01KC0000000000000000000001";
const NEW = "01KC0000000000000000000002";
const LIVE = "01KC0000000000000000000003";
const PLANS = "01KC0000000000000000000004";
const FOLLOW = "01KC0000000000000000000005";

let dir: string;
let contentDirectory: string;

interface Held {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  held: Record<string, unknown>;
}

/** A run's transcript records: its ask, its calls, and each held answer. */
function runRecords(id: string, prompt: string, at: number, held: Held[]) {
  const t = new Date(at).toISOString();
  return [
    {
      t,
      type: "start",
      job: id,
      model: "claude-sonnet-5",
      api: "anthropic",
      tools: [],
      hold: true,
    },
    { t, type: "message", job: id, message: { role: "user", text: prompt } },
    {
      t,
      type: "message",
      job: id,
      message: {
        role: "assistant",
        text: "",
        toolCalls: held.map((call) => ({
          id: call.id,
          name: call.tool,
          input: call.input,
        })),
      },
    },
    ...held.map((call) => ({
      t,
      type: "message",
      job: id,
      message: {
        role: "tool",
        toolCallId: call.id,
        name: call.tool,
        content: "{}",
        held: call.held,
      },
    })),
  ];
}

/** An agent run as the job store and the transcript keep it. */
async function plantRun(
  id: string,
  {
    prompt,
    at,
    status = "done",
    held,
    continues,
    earlier = [],
  }: {
    prompt: string;
    at: number;
    status?: JobMeta["status"];
    held: Held[];
    /** A follow-up: the run it continues. */
    continues?: string;
    /** The conversation's records so far (a follow-up copies them, Ec3). */
    earlier?: unknown[];
  },
): Promise<unknown[]> {
  const meta: JobMeta = {
    ...newJobMeta(
      id,
      {
        kind: "agent",
        label: prompt,
        spec: { prompt, hold: true, ...(continues ? { continues } : {}) },
        status,
      },
      at,
    ),
    startedAt: at,
    ...(status === "done"
      ? { endedAt: at + 60_000, result: { stopReason: "done" } }
      : { updatedAt: Date.now() }),
  };
  await writeJobMeta(dir, meta);
  const records = [...earlier, ...runRecords(id, prompt, at, held)];
  await writeFile(
    transcriptPath(dir, id),
    records.map((record) => JSON.stringify(record)).join("\n") + "\n",
  );
  return records;
}

const importCall = (id: string, slug: string): Held => ({
  id,
  tool: "recipe_import",
  input: { url: `https://example.test/${slug}` },
  held: { url: `https://example.test/${slug}`, slug, name: slug },
});

/** The count, the list's `pending`, and the count's conversations. */
async function both() {
  const [count, waiting] = await Promise.all([
    curatorWaitingCount({ dir }),
    curatorWaiting({ dir, contentDirectory }),
  ]);
  return { count, pending: waiting.pending };
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "waiting-count-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "waiting-count-content-"));
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  auth.mockReset();
  auth.mockResolvedValue({ user: { email: EDITOR } });

  const now = Date.now();
  await plantRun(OLD, {
    prompt: "3 quick shrimp dinners",
    at: now - 48 * HOUR,
    held: [
      importCall("call_1", "sheet-pan-shrimp"),
      importCall("call_2", "garlic-shrimp"),
      importCall("call_3", "shrimp-tacos"),
    ],
  });
  await plantRun(NEW, {
    prompt: "2 chickpea stews",
    at: now - HOUR,
    held: [
      importCall("call_9", "chickpea-stew"),
      importCall("call_10", "shrimp-scampi"),
    ],
  });
  await recordDecisions(dir, NEW, {
    call_10: { state: "discarded", at: now - 10 * 60_000, by: EDITOR },
  });
  await plantRun(LIVE, {
    prompt: "Tag my soups",
    at: now - 60_000,
    status: "running",
    held: [
      {
        id: "call_20",
        tool: "term_assign",
        input: { slug: "soups", add: ["gyudon"] },
        held: { wouldAdd: ["gyudon"] },
      },
    ],
  });
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeCachedEnvironments();
  await rm(dir, { recursive: true, force: true });
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("waitingRows (65h)", () => {
  it("counts undecided calls, one row per replace pair, the newest plan alone", () => {
    const held = [
      { id: "a", job: "r" },
      { id: "b", job: "r" },
      { id: "c", job: "r", alternativeTo: "b" },
      { id: "d", job: "r" },
      { id: "e", job: "r", supersedes: "d" },
    ];
    expect(waitingRows(held, () => false)).toBe(3);
    /* The newer plan decided: the older one shows in its place. */
    expect(waitingRows(held, (call) => call.id === "e")).toBe(3);
    /* The Replace decided: its other choice stands alone. */
    expect(waitingRows(held, (call) => call.id === "b")).toBe(3);
    expect(waitingRows(held, () => true)).toBe(0);
  });
});

describe("curatorWaitingCount (65h)", () => {
  it("is the waiting list's pending: undecided calls over every recent conversation", async () => {
    const { count, pending } = await both();
    expect(pending).toBe(5);
    expect(count).toEqual({ pending: 5, runs: 3 });

    /* A decision lowers it at once (the review file moved). */
    await recordDecisions(dir, OLD, {
      call_1: { state: "discarded", at: Date.now(), by: EDITOR },
      call_2: { state: "discarded", at: Date.now(), by: EDITOR },
    });
    const after = await both();
    expect(after.pending).toBe(3);
    expect(after.count).toEqual({ pending: 3, runs: 3 });
  });

  it("follows the list on a replace's pair and a plan planned again", async () => {
    await plantRun(PLANS, {
      prompt: "Replace my dinners plan",
      at: Date.now() - 2 * HOUR,
      held: [
        {
          id: "call_30",
          tool: "group_create",
          input: { group: { slug: "weeknights", name: "Weeknights" } },
          held: { slug: "weeknights", name: "Weeknights" },
        },
        {
          id: "call_31",
          tool: "group_create",
          input: { group: { slug: "weeknights", name: "Weeknights" } },
          held: {
            slug: "weeknights",
            name: "Weeknights",
            supersedes: { job: PLANS, call: "call_30" },
          },
        },
        {
          id: "call_40",
          tool: "group_set_items",
          input: { slug: "dinners", items: [{ slug: "gyudon" }] },
          held: { slug: "dinners", name: "Dinners" },
        },
        {
          id: "call_41",
          tool: "group_create",
          input: { group: { slug: "dinners-2", name: "Dinners 2" } },
          held: {
            slug: "dinners-2",
            name: "Dinners 2",
            alternativeTo: "call_40",
          },
        },
      ],
    });
    const first = await both();
    /* 5 + the newer plan + the replace (its pair folded in). */
    expect(first.pending).toBe(7);
    expect(first.count.pending).toBe(7);

    await recordDecisions(dir, PLANS, {
      call_31: { state: "discarded", at: Date.now(), by: EDITOR },
    });
    const again = await both();
    /* The older version shows once the newer is decided. */
    expect(again.pending).toBe(7);
    expect(again.count.pending).toBe(7);
  });

  it("counts a follow-up's conversation once, and a pruned run's calls not at all", async () => {
    /* NEW's follow-up: its transcript carries NEW's records, and one more. */
    const now = Date.now();
    const earlier = runRecords(NEW, "2 chickpea stews", now - HOUR, [
      importCall("call_9", "chickpea-stew"),
      importCall("call_10", "shrimp-scampi"),
    ]);
    await plantRun(FOLLOW, {
      prompt: "and a lentil one",
      at: now - 30 * 60_000,
      continues: NEW,
      earlier,
      held: [importCall("call_11", "lentil-stew")],
    });
    const followed = await both();
    expect(followed.pending).toBe(6);
    expect(followed.count).toEqual({ pending: 6, runs: 3 });

    /* OLD pruned (its record gone): its undecided calls expired. */
    await unlink(metaPath(dir, OLD));
    const pruned = await both();
    expect(pruned.pending).toBe(3);
    expect(pruned.count).toEqual({ pending: 3, runs: 2 });
  });
});

describe("GET /api/agent/waiting/count (65h)", () => {
  it("answers a read token and a signed-in editor, and refuses a guest", async () => {
    const signedIn = await countRoute(
      new Request("http://editor/api/agent/waiting/count"),
    );
    expect(signedIn.status).toBe(200);
    expect(signedIn.headers.get("cache-control")).toBe("no-store");
    expect(await signedIn.json()).toEqual({ pending: 5, runs: 3 });

    await writeUser(contentDirectory, { email: EDITOR, password: "hashed" });
    const read = await addTokenToUser(contentDirectory, EDITOR, "read", {
      scope: "read",
    });
    auth.mockResolvedValue(null);
    const token = await countRoute(
      new Request("http://editor/api/agent/waiting/count", {
        headers: { authorization: `Bearer ${read}` },
      }),
    );
    expect(token.status).toBe(200);
    expect(((await token.json()) as { pending: number }).pending).toBe(5);

    const guest = await countRoute(
      new Request("http://editor/api/agent/waiting/count"),
    );
    expect(guest.status).toBe(401);
  });
});
