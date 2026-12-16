// @vitest-environment node
//
// 65e (Roger's x01 and x04 on the 63 confirm page): `/curator`'s "Waiting
// on you" reads every held change still waiting across the recent
// conversations, grouped by the line of the ask that held it, each with
// what its run knew (the pick's reason and musts, a plan's dishes, your
// recipe beside a pick whose slug is yours), what is working and what was
// decided today; and the walk orders the backlog oldest first. The runs
// are planted as job records and transcripts in the shapes the loop and
// the intents write — no model, no web. Pinned: a compound ask's two lines
// from one run, a newer run's line first, a decided call in Done and not
// waiting, a live conversation's line marked live and left out of the
// walk, and the route answering the same as read scope. And (the PR's
// review): one row for a plan planned again (the older marked once the
// newer is decided), one row for a replace and its "Save as a new plan",
// a tagging never tickable, sure picks ticked only from the last day, and
// a read token reading the list but never deciding.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import { auth } from "./stub_auth.js";
import {
  addTokenToUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";
import { createLocalBackend } from "../websites/recipe-website/editor/cli/backend/local";
import {
  newJobMeta,
  transcriptPath,
  writeJobMeta,
  type JobMeta,
} from "../websites/recipe-website/editor/controller/jobs/store";
import { recordDecisions } from "../websites/recipe-website/editor/controller/agent/reviewStore";
import { curatorWaiting } from "../websites/recipe-website/editor/controller/agent/waiting";
import {
  tickable,
  tickedByDefault,
  walkOrder,
} from "../websites/recipe-website/editor/controller/agent/waitingWalk";

const { GET: waitingRoute } =
  await import("../websites/recipe-website/editor/src/app/api/agent/waiting/route");
const { POST: reviewRoute } =
  await import("../websites/recipe-website/editor/src/app/api/agent/[id]/review/route");

const EDITOR = "admin@nextmail.com";
const HOUR = 60 * 60_000;

/* ULIDs, oldest to newest by their time part. */
const OLD = "01KC0000000000000000000001";
const NEW = "01KC0000000000000000000002";
const LIVE = "01KC0000000000000000000003";
const PLANS = "01KC0000000000000000000004";

let dir: string;
let contentDirectory: string;

interface Held {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  held: Record<string, unknown>;
}

/** An agent run as the job store and the transcript keep it. */
async function plantRun(
  id: string,
  {
    prompt,
    at,
    status = "done",
    outcome,
    held,
  }: {
    prompt: string;
    at: number;
    status?: JobMeta["status"];
    outcome?: unknown;
    held: Held[];
  },
): Promise<void> {
  const meta: JobMeta = {
    ...newJobMeta(
      id,
      {
        kind: "agent",
        label: prompt,
        spec: { prompt, hold: true },
        status,
      },
      at,
    ),
    startedAt: at,
    ...(status === "done"
      ? { endedAt: at + 60_000, result: { stopReason: "done", outcome } }
      : { updatedAt: Date.now() }),
  };
  await writeJobMeta(dir, meta);
  const t = new Date(at).toISOString();
  const records = [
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
  await writeFile(
    transcriptPath(dir, id),
    records.map((record) => JSON.stringify(record)).join("\n") + "\n",
  );
}

const SHEET_PAN = "https://cozy.example/sheet-pan-shrimp";
const GARLIC = "https://skinny.example/honey-garlic-shrimp";
const SCAMPI = "https://other.example/shrimp-scampi";
const STEW = "https://veg.example/chickpea-stew";

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "waiting-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "waiting-content-"));
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  auth.mockReset();
  auth.mockResolvedValue({ user: { email: EDITOR } });
  const backend = createLocalBackend({ contentDirectory, inProcess: true });
  await backend.createRecipe({
    name: "Honey Garlic Shrimp",
    ingredients: ["1 lb shrimp", "3 tbsp honey", "4 cloves garlic"],
    instructions: ["Cook."],
    tags: ["seafood", "quick"],
  });
  await backend.createRecipe({
    name: "Gyudon",
    ingredients: ["1 lb beef"],
    instructions: ["Simmer."],
  });

  const now = Date.now();
  /* Two days ago: a two-line ask — three shrimp picks (one at your slug)
   * and a plan. */
  await plantRun(OLD, {
    prompt: "3 quick shrimp dinners I don't already have\nPlan dinners",
    at: now - 48 * HOUR,
    outcome: {
      kind: "parts",
      parts: [
        {
          ask: "3 quick shrimp dinners I don't already have",
          intent: "online",
          text: "",
          calls: ["call_1", "call_2"],
          outcome: {
            kind: "online",
            subject: "shrimp dinners",
            count: 3,
            constraints: ["quick"],
            proposed: [
              {
                url: SHEET_PAN,
                name: "Sheet Pan Shrimp",
                call: "call_1",
                why: "One pan, twenty minutes.",
                meets: ["quick"],
                tags: ["main", "seafood"],
              },
              {
                url: GARLIC,
                name: "Garlic Shrimp",
                call: "call_2",
                misses: ["quick"],
              },
            ],
            close: [
              {
                url: SCAMPI,
                name: "Shrimp Scampi",
                like: { slug: "honey-garlic-shrimp", name: "Honey Garlic" },
              },
            ],
            had: [],
          },
        },
        {
          ask: "Plan dinners",
          intent: "plan",
          text: "",
          calls: ["call_3"],
          outcome: {
            kind: "plan",
            name: "Dinners",
            slug: "dinners",
            tags: [],
            items: [{ slug: "gyudon", label: "Mon", name: "Gyudon" }],
            unresolved: [],
            ambiguous: [],
            empty: [],
            proposed: true,
          },
        },
      ],
    },
    held: [
      {
        id: "call_1",
        tool: "recipe_import",
        input: { url: SHEET_PAN },
        held: {
          url: SHEET_PAN,
          slug: "sheet-pan-shrimp",
          name: "Sheet Pan Shrimp",
        },
      },
      {
        id: "call_2",
        tool: "recipe_import",
        input: { url: GARLIC },
        held: {
          url: GARLIC,
          slug: "honey-garlic-shrimp",
          name: "Garlic Shrimp",
        },
      },
      {
        id: "call_3",
        tool: "group_create",
        input: {
          group: {
            slug: "dinners",
            name: "Dinners",
            items: [{ slug: "gyudon", label: "Mon" }],
          },
        },
        held: { slug: "dinners", name: "Dinners" },
      },
    ],
  });
  /* An hour ago: one pick waiting, one skipped. */
  await plantRun(NEW, {
    prompt: "2 chickpea stews",
    at: now - HOUR,
    outcome: {
      kind: "online",
      subject: "chickpea stews",
      count: 2,
      proposed: [
        { url: STEW, name: "Chickpea Stew", call: "call_9" },
        { url: SCAMPI, name: "Shrimp Scampi", call: "call_10" },
      ],
      close: [],
      had: [],
    },
    held: [
      {
        id: "call_9",
        tool: "recipe_import",
        input: { url: STEW },
        held: { url: STEW, slug: "chickpea-stew", name: "Chickpea Stew" },
      },
      {
        id: "call_10",
        tool: "recipe_import",
        input: { url: SCAMPI },
        held: { url: SCAMPI, slug: "shrimp-scampi", name: "Shrimp Scampi" },
      },
    ],
  });
  await recordDecisions(dir, NEW, {
    call_10: { state: "discarded", at: now - 10 * 60_000, by: EDITOR },
  });
  /* Still working, holding one already. */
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

describe("curatorWaiting (65e)", () => {
  it("groups every waiting call by its line across runs, with what each run knew", async () => {
    const waiting = await curatorWaiting({ dir, contentDirectory });
    expect(waiting.lines.map((line) => [line.job, line.ask])).toEqual([
      [LIVE, "Tag my soups"],
      [NEW, "2 chickpea stews"],
      [OLD, "3 quick shrimp dinners I don't already have"],
      [OLD, "Plan dinners"],
    ]);
    expect(waiting.pending).toBe(5);

    const [live, stews, shrimp, plan] = waiting.lines;
    expect(live.live).toBe(true);
    expect(stews.live).toBe(false);
    expect(stews.items.map((item) => item.call.id)).toEqual(["call_9"]);

    expect(shrimp.part).toEqual({ index: 1, of: 2 });
    expect(shrimp.constraints).toEqual(["quick"]);
    const [sheet, garlic] = shrimp.items;
    expect(sheet).toMatchObject({
      kind: "import",
      name: "Sheet Pan Shrimp",
      site: "cozy.example",
      why: "One pan, twenty minutes.",
      meets: ["quick"],
      tags: ["main", "seafood"],
    });
    expect(sheet.yours).toBeUndefined();
    /* Its slug is your recipe's: offered "Import as …", yours beside it. */
    expect(garlic.misses).toEqual(["quick"]);
    expect(garlic.call.taken?.slug).toBe("honey-garlic-shrimp");
    expect(garlic.call.offerSlug).toBe("honey-garlic-shrimp-skinny");
    expect(garlic.yours).toMatchObject({
      slug: "honey-garlic-shrimp",
      name: "Honey Garlic Shrimp",
      tags: ["seafood", "quick"],
      ingredients: ["1 lb shrimp", "3 tbsp honey", "4 cloves garlic"],
    });
    expect(shrimp.close).toEqual([
      expect.objectContaining({
        name: "Shrimp Scampi",
        site: "other.example",
        like: expect.objectContaining({ name: "Honey Garlic Shrimp" }),
      }),
    ]);

    expect(plan.part).toEqual({ index: 2, of: 2 });
    expect(plan.items[0]).toMatchObject({
      kind: "plan",
      name: "Dinners",
      plan: { items: [{ slug: "gyudon", name: "Gyudon", label: "Mon" }] },
    });

    /* Done: today's skip; the two-day-old run decided nothing. */
    expect(
      waiting.done.map((done) => [done.item.call.id, done.item.call.state]),
    ).toEqual([["call_10", "discarded"]]);
    expect(waiting.working.map((run) => run.run)).toEqual([LIVE]);
  });

  it("walks the backlog oldest first, or run by run, leaving a live run out", async () => {
    const { lines } = await curatorWaiting({ dir, contentDirectory });
    expect(walkOrder(lines).map((step) => step.item.call.id)).toEqual([
      "call_1",
      "call_2",
      "call_3",
      "call_9",
    ]);
    expect(walkOrder(lines, "run").map((step) => step.item.call.id)).toEqual([
      "call_9",
      "call_1",
      "call_2",
      "call_3",
    ]);
  });

  it("shows a plan planned again once, folds a replace's pair, and never ticks a tagging", async () => {
    const now = Date.now();
    await plantRun(PLANS, {
      prompt: "Replace my dinners plan",
      at: now - 2 * HOUR,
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
        {
          id: "call_50",
          tool: "term_assign",
          input: { slug: "soups", add: ["gyudon"] },
          held: { wouldAdd: ["gyudon"] },
        },
      ],
    });
    const rowsOf = async () => {
      const { lines } = await curatorWaiting({ dir, contentDirectory });
      const line = lines.find((each) => each.job === PLANS)!;
      return { line, items: line.items };
    };

    const { line, items } = await rowsOf();
    /* The newer version alone; the replace with its pair folded in. */
    expect(items.map((item) => [item.call.id, item.kind])).toEqual([
      ["call_31", "plan"],
      ["call_40", "replace"],
      ["call_50", "tag"],
    ]);
    expect(items[1].alternatives).toEqual(["call_41"]);
    expect(items.map((item) => tickable(line, item))).toEqual([
      false,
      false,
      false,
    ]);

    /* The newer skipped: the older shows, marked, never ticked. */
    await recordDecisions(dir, PLANS, {
      call_31: { state: "discarded", at: now, by: EDITOR },
    });
    const again = await rowsOf();
    expect(again.items[0]).toMatchObject({
      call: { id: "call_30" },
      kind: "plan",
      older: true,
    });
    expect(tickedByDefault(again.line, again.items[0])).toBe(false);
  });

  it("ticks a sure pick for you only when its run is from the last day", async () => {
    const { lines } = await curatorWaiting({ dir, contentDirectory });
    const stews = lines.find((line) => line.job === NEW)!;
    const shrimp = lines.find(
      (line) => line.job === OLD && line.part?.index === 1,
    )!;
    expect(tickedByDefault(stews, stews.items[0])).toBe(true);
    /* Two days old: tickable, not ticked for you. */
    expect(tickable(shrimp, shrimp.items[0])).toBe(true);
    expect(tickedByDefault(shrimp, shrimp.items[0])).toBe(false);
  });

  it("GET /api/agent/waiting answers a read token; its POST review refuses one", async () => {
    await writeUser(contentDirectory, { email: EDITOR, password: "hashed" });
    const read = await addTokenToUser(contentDirectory, EDITOR, "read", {
      scope: "read",
    });
    auth.mockResolvedValue(null);
    const bearer = { authorization: `Bearer ${read}` };
    const listed = await waitingRoute(
      new Request("http://editor/api/agent/waiting", { headers: bearer }),
    );
    expect(listed.status).toBe(200);
    expect(((await listed.json()) as { pending: number }).pending).toBe(5);

    const write = await reviewRoute(
      new Request(`http://editor/api/agent/${NEW}/review`, {
        method: "POST",
        headers: { ...bearer, "content-type": "application/json" },
        body: JSON.stringify({ decisions: [{ call: "call_9", apply: false }] }),
      }),
      { params: Promise.resolve({ id: NEW }) },
    );
    expect(write.status).toBe(403);
    /* Nothing was decided. */
    const { lines } = await curatorWaiting({ dir, contentDirectory });
    expect(
      lines.find((line) => line.job === NEW)?.items.map((item) => item.call.id),
    ).toEqual(["call_9"]);
  });

  it("GET /api/agent/waiting answers the same, signed in", async () => {
    const response = await waitingRoute(
      new Request("http://editor/api/agent/waiting"),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      pending: number;
      lines: unknown[];
    };
    expect(body.pending).toBe(5);
    expect(body.lines).toHaveLength(4);

    auth.mockResolvedValue(null);
    const guest = await waitingRoute(
      new Request("http://editor/api/agent/waiting"),
    );
    expect(guest.status).toBe(401);
  });
});
