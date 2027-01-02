import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import type { APIRequestContext, Route } from "@playwright/test";
import { test, expect, type Page } from "../support/test";
import { openPalette, palette, signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";
import { fixWidth, snapshotLocator } from "../support/visual";

/*
 * 51d: `/curator` by intent — the intent row and its guess, the picker's
 * two local models, the plan's steps live, and the result cards per outcome
 * kind (online's held imports, mine's judged groups, plan's held plan).
 *
 * The first test runs real asks on a stand-in Ollama on loopback (never a
 * real model; the open loop, which answers in a line). The cards' tests
 * drive the page with **stubbed job results**: `GET /api/agent/<id>` and its
 * review are answered by the spec (`page.route`), exactly in the shapes 51b
 * ships, so each outcome kind is shown without a model, SearXNG or a web
 * page. A card's Import / Approve / Skip is checked as the review POST it
 * sends; "Add to shopping list" goes to the real server.
 */
let model: Server;
let modelUrl: string;
/** Every ask the stand-in was sent. */
const asked: string[] = [];

test.beforeAll(async () => {
  model = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      response.writeHead(200, { "content-type": "application/json" });
      if (request.url !== "/api/chat") {
        response.end(JSON.stringify({ models: [{ name: "qwen3:8b" }] }));
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString()) as {
        model: string;
        messages: { role: string; content?: string }[];
      };
      asked.push(
        `${body.model}: ${body.messages.filter((m) => m.role === "user").at(-1)?.content ?? ""}`,
      );
      response.end(
        JSON.stringify({
          model: body.model,
          message: { role: "assistant", content: "Nothing to do here." },
          done: true,
          done_reason: "stop",
          prompt_eval_count: 900,
          eval_count: 12,
        }),
      );
    });
  });
  await new Promise<void>((resolve) =>
    model.listen(0, "127.0.0.1", () => resolve()),
  );
  modelUrl = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  model.closeAllConnections();
  await new Promise<void>((resolve) => model.close(() => resolve()));
});

/** The stand-in on, with (51d) a curator model of its own, or off. */
async function useModel(
  request: APIRequestContext,
  url?: string,
  agent?: string,
) {
  const query = url
    ? `?url=${encodeURIComponent(url)}${agent ? `&agent=${encodeURIComponent(agent)}` : ""}`
    : "";
  const response = await request.get(`/settings/test-llm${query}`);
  expect(response.ok()).toBe(true);
}

const FIRST_VISIT = 30_000;
const RUN = 30_000;

async function axeClean(page: Page) {
  /* 60a: a button just clicked keeps the pointer, and its hover colour:
   * read the page at rest. */
  await page.mouse.move(0, 0);
  await expectNoViolations(page);
}

/** Signed in, on the ask with no job picked, or at `path`. */
async function signInAndOpen(page: Page, path = "/curator?job=ask") {
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
  await page.goto(path, { timeout: FIRST_VISIT });
}

const askBox = (page: Page) =>
  page.getByLabel("What are you after?", { exact: true });
const runIntents = (page: Page) => page.getByTestId("curator-run-intents");
/** "How I read it": the run's kind and wishes as parts to tap. */
const reading = (page: Page) => page.getByTestId("curator-reading");
const wishParts = (page: Page) => reading(page).getByTestId("curator-wish");
const partPanel = (page: Page) => page.getByTestId("curator-tile-panel");
/** Open a part's panel by what the part says. */
async function openPart(page: Page, words: string | RegExp) {
  const part = reading(page)
    .getByTestId("curator-tiles")
    .getByRole("button", { name: words });
  await expectHydrated(part);
  await part.click();
  await expect(part).toHaveAttribute("aria-expanded", "true");
}
/** The kind's part, opened: the row of kinds and what the run took. */
async function openKind(page: Page) {
  const part = page.getByTestId("curator-tile-kind").getByRole("button");
  await expectHydrated(part);
  await part.click();
  await expect(runIntents(page)).toBeVisible();
}
const askAgain = (page: Page) =>
  reading(page).getByRole("button", { name: "Ask again with these changes" });
const intentButton = (scope: ReturnType<Page["getByTestId"]>, name: string) =>
  scope.getByRole("button", { name, exact: true });
const status = (page: Page) => page.getByTestId("curator-status");

/* ------------------------------------------------------------------ */
/* Stubbed runs: 51b's shapes                                           */
/* ------------------------------------------------------------------ */

const T0 = Date.parse("2026-11-28T10:00:00.000Z");
const iso = (offset: number) => new Date(T0 + offset * 1000).toISOString();

interface HeldStub {
  id: string;
  tool: string;
  phrase: string;
  input: Record<string, unknown>;
  held: Record<string, unknown>;
}

interface RunStub {
  id: string;
  prompt: string;
  /** 57a: `asks`, an ask of several lines. */
  intent: { id: string; by: string; why?: string; asks?: number };
  outcome?: unknown;
  held: HeldStub[];
  /** Pages set aside as close to yours, as the review answers them. */
  close?: (Record<string, unknown> & {
    call: Record<string, unknown> & { id: string };
  })[];
  answer: string;
  /** 51e2: review notes the run's view carries (oldest first). */
  reviewNotes?: Record<string, unknown>[];
  /** The job's top-level step lines, in order. */
  lines: { step: string; data?: Record<string, unknown>; ok?: boolean }[];
  /**
   * 57d: the run this one follows up (ended): its records come first in
   * this one's transcript (Ec3), and its held calls are in the review.
   */
  continues?: RunStub;
}

const USAGE = {
  inputTokens: 4200,
  outputTokens: 300,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  webSearchRequests: 0,
  webFetchRequests: 0,
};

function jobLines(run: RunStub, upTo = run.lines.length, openLast = false) {
  const out: Record<string, unknown>[] = [];
  run.lines.slice(0, upTo).forEach((line, index) => {
    const n = index + 1;
    out.push({
      t: iso(n),
      step: line.step,
      phase: "start",
      level: "info",
      n,
      ...(line.data ? { data: line.data } : {}),
    });
    if (openLast && index === upTo - 1) return;
    out.push({
      t: iso(n),
      step: line.step,
      phase: "end",
      level: "info",
      n,
      ms: 400,
      ok: line.ok !== false,
    });
  });
  return out;
}

function transcript(run: RunStub, ended: boolean): Record<string, unknown>[] {
  const records: Record<string, unknown>[] = [
    /* 57d: a follow-up's transcript is the whole conversation (Ec3). */
    ...(run.continues ? transcript(run.continues, true) : []),
    {
      t: iso(0),
      type: "start",
      job: run.id,
      ...(run.continues ? { continues: run.continues.id } : {}),
      model: "qwen3.5:9b",
      api: "ollama",
      tools: ["recipe_search", "web_search", "page_inspect", "recipe_import"],
      hold: true,
      intent: run.intent,
    },
    {
      t: iso(0),
      type: "message",
      job: run.id,
      message: { role: "user", text: run.prompt },
    },
  ];
  run.held.forEach((call, index) => {
    records.push(
      {
        t: iso(index + 1),
        type: "message",
        job: run.id,
        message: {
          role: "assistant",
          text: `Holding ${call.phrase}.`,
          toolCalls: [{ id: call.id, name: call.tool, input: call.input }],
        },
      },
      {
        t: iso(index + 1),
        type: "message",
        job: run.id,
        message: {
          role: "tool",
          toolCallId: call.id,
          name: call.tool,
          content: JSON.stringify({ held: true }),
          held: call.held,
        },
      },
    );
  });
  if (!ended) return records;
  records.push(
    {
      t: iso(30),
      type: "message",
      job: run.id,
      message: { role: "assistant", text: run.answer, toolCalls: [] },
    },
    {
      t: iso(30),
      type: "end",
      job: run.id,
      stop: "done",
      usage: USAGE,
      model: "qwen3.5:9b",
      api: "ollama",
      turns: 3,
      toolCalls: run.lines.length,
      trimmed: 0,
      durationMs: 30_000,
    },
  );
  return records;
}

function meta(run: RunStub, ended: boolean) {
  return {
    id: run.id,
    kind: "agent",
    label: `ask: ${run.prompt}`,
    status: ended ? "done" : "running",
    tier: "interactive",
    resources: [],
    pid: 1,
    host: "test",
    pidns: null,
    nonce: "n",
    queuedAt: T0,
    startedAt: T0,
    ...(ended ? { endedAt: T0 + 30_000 } : {}),
    /* 57d: a follow-up is sent with no intent, as the page sends it. */
    spec: run.continues
      ? {
          kind: "agent",
          prompt: run.prompt,
          hold: true,
          continues: run.continues.id,
        }
      : { kind: "agent", prompt: run.prompt, hold: true, intent: "auto" },
    ...(ended
      ? {
          result: {
            text: run.answer,
            stopReason: "done",
            usage: USAGE,
            turns: 3,
            toolCalls: run.lines.length,
            trimmed: 0,
            durationMs: 30_000,
            model: "qwen3.5:9b",
            api: "ollama",
            intent: run.intent,
            ...(run.outcome ? { outcome: run.outcome } : {}),
          },
        }
      : {}),
  };
}

/**
 * Answer the page's reads of a stubbed run: the run view (its offsets
 * honoured, so nothing repeats), its review — each held call as `states`
 * has it — and its changes (none). `progress` (live runs) says how far the
 * run has got on each read: `{lines, ended}`.
 */
async function stubRun(
  page: Page,
  run: RunStub,
  {
    progress,
    refuseOnce = [],
    decided = {},
    queueImports = false,
  }: {
    progress?: (read: number) => {
      lines: number;
      open: boolean;
      ended: boolean;
    };
    /** Calls whose first decision the editor refuses (400), as it would a
     * call another tab decided first. */
    refuseOnce?: string[];
    /** 53b: calls decided before the page reads the review (the curator's
     * own approvals), with the review row's fields (`state`, `auto`, …). */
    decided?: Record<string, Record<string, unknown>>;
    /** 62k: a queued Import answers `queued`, until `advance` lands it. */
    queueImports?: boolean;
  } = {},
) {
  const refusing = new Set(refuseOnce);
  /* 57d: a follow-up's review holds the conversation's held calls, each
   * with the run it was made in (48b, Db2). */
  const heldIn = [
    ...(run.continues?.held ?? []).map((call) => ({
      call,
      job: run.continues!.id,
    })),
    ...run.held.map((call) => ({ call, job: run.id })),
  ];
  const states = new Map<string, string>(
    heldIn.map(({ call }) => [
      call.id,
      String(decided[call.id]?.state ?? "pending"),
    ]),
  );
  /* "Import it anyway": a set-aside page is no held call, so it is counted
   * nowhere (`pending`). */
  const closeStates = new Map<string, Record<string, unknown>>();
  const posted: unknown[] = [];
  /** 51g: the notes the page posted. */
  const written: Record<string, unknown>[] = [];
  let reads = 0;
  let reviewReads = 0;
  /* 62k review 2: the next review POST waits for this, when set. */
  let postGate: Promise<void> | undefined;
  /* 62k review 2: a queued Import's job, named on the next read — the
   * real Save answers before its job exists. */
  const jobOnNextRead = new Set<string>();
  const review = (live: boolean) => ({
    calls: heldIn.map(({ call, job }) => ({
      id: call.id,
      job,
      tool: call.tool,
      phrase: call.phrase,
      input: call.input,
      held: call.held,
      ...decided[call.id],
      state: states.get(call.id),
    })),
    ...(run.close
      ? {
          close: run.close.map((each) => {
            const { savedName, ...standing } =
              closeStates.get(each.call.id) ?? {};
            return {
              ...each,
              ...(savedName ? { savedName } : {}),
              call: { ...each.call, job: run.id, ...standing },
            };
          }),
        }
      : {}),
    pending: [...states.values()].filter((state) => state === "pending").length,
    live,
  });
  await page.route(
    new RegExp(`/api/agent/${run.id}(/[a-z]+)?(\\?.*)?$`),
    async (route: Route) => {
      const url = new URL(route.request().url());
      const tail = url.pathname.split(`/api/agent/${run.id}`)[1] ?? "";
      if (tail === "/note" && route.request().method() === "POST") {
        /* 51g: the note the page writes, kept as the server would. */
        const body = route.request().postDataJSON() as Record<string, unknown>;
        const note = {
          id: `01JD51G0NOTE00000000000${String(written.length + 1).padStart(3, "0")}`,
          by: body.by,
          at: iso(9_000 + written.length),
          verdict: body.verdict,
          text: body.text,
        };
        written.push(body);
        await route.fulfill({
          status: 201,
          json: { job: run.id, note, notes: [note] },
        });
        return;
      }
      if (tail === "/changes") {
        await route.fulfill({
          status: 404,
          json: { error: { message: "none" } },
        });
        return;
      }
      if (tail === "/review") {
        if (route.request().method() === "POST") {
          const body = route.request().postDataJSON() as {
            decisions: {
              call: string;
              apply: boolean;
              retry?: boolean;
              suffix?: boolean;
              slug?: string;
              name?: string;
              queue?: boolean;
              siteName?: boolean;
            }[];
          };
          posted.push(body);
          if (postGate) {
            const held = postGate;
            postGate = undefined;
            await held;
          }
          const anyway = run.close?.find(
            (each) => each.call.id === body.decisions[0]?.call,
          );
          if (anyway) {
            const { siteName } = body.decisions[0];
            closeStates.set(anyway.call.id, {
              state: "queued",
              decidedAt: Date.now(),
              ...(siteName
                ? {
                    savedName: (anyway.offer as { named: { name: string } })
                      .named.name,
                  }
                : {}),
            });
            await route.fulfill({ json: review(false) });
            return;
          }
          /* As `applyReview` does: every decision checked before any runs;
           * a call not held, or already decided, is 400 and nothing runs. */
          const refused = body.decisions.find(
            (decision) =>
              refusing.has(decision.call) ||
              /* 53b: a retry goes only to a failed call that offers one. */
              (decision.retry
                ? states.get(decision.call) !== "failed" ||
                  !decided[decision.call]?.retrySlug
                : /* 54a: the offer goes only to a pending taken slug. */
                  decision.suffix
                  ? states.get(decision.call) !== "pending" ||
                    !decided[decision.call]?.offerSlug
                  : states.get(decision.call) !== "pending"),
          );
          if (refused) {
            refusing.delete(refused.call);
            await route.fulfill({
              status: 400,
              json: {
                error: {
                  code: "validation",
                  message: states.has(refused.call)
                    ? `${refused.call} was already reviewed.`
                    : `${refused.call} is not a held change of this run.`,
                },
              },
            });
            return;
          }
          for (const decision of body.decisions) {
            /* 62k: an Import queued as its own job answers queued. */
            states.set(
              decision.call,
              decision.apply
                ? decision.queue && queueImports
                  ? "queued"
                  : "applied"
                : "discarded",
            );
            if (decision.queue && queueImports) {
              jobOnNextRead.add(decision.call);
            }
            const named = decision.name?.trim();
            if (decision.apply && named) {
              /* 57c: as `applyReview` answers a named new plan — saved
               * under the name, at a slug that follows it (`savedAs`). */
              decided[decision.call] = {
                ...decided[decision.call],
                savedAs: {
                  name: named,
                  slug: named
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/^-|-$/g, ""),
                },
              };
            }
            if (decision.retry || decision.suffix) {
              /* As `applyReview` answers a retry (saved at its retrySlug)
               * or 54a's offer (at its offerSlug). */
              const held = run.held.find((call) => call.id === decision.call);
              const taken = decided[decision.call]?.taken;
              decided[decision.call] = {
                appliedSlug: decision.retry
                  ? decided[decision.call]?.retrySlug
                  : decided[decision.call]?.offerSlug,
                renamedFrom: held?.held.slug,
                /* 54a review (finding 4): the person's choice, said so. */
                chosen: true,
                ...(taken ? { taken } : {}),
              };
            }
          }
        } else {
          reviewReads += 1;
          for (const call of jobOnNextRead) {
            decided[call] = {
              ...decided[call],
              importJob: `01JD62K0J0B00000000000${call.replace(/\D/g, "").padStart(4, "0")}`,
            };
          }
          jobOnNextRead.clear();
        }
        await route.fulfill({ json: review(false) });
        return;
      }
      reads += 1;
      const now = progress?.(reads) ?? {
        lines: run.lines.length,
        open: false,
        ended: true,
      };
      const from = Number(url.searchParams.get("from") ?? 0);
      const transcriptFrom = Number(
        url.searchParams.get("transcriptFrom") ?? 0,
      );
      /* Offsets as counts: what was answered already is not answered again. */
      const lines = jobLines(run, now.lines, now.open && !now.ended);
      const records = transcript(run, now.ended);
      await route.fulfill({
        json: {
          job: run.id,
          meta: meta(run, now.ended),
          lines: lines.slice(from),
          next: lines.length,
          live: !now.ended,
          transcript: records.slice(transcriptFrom),
          transcriptNext: records.length,
          ...(run.reviewNotes?.length ? { reviewNotes: run.reviewNotes } : {}),
        },
      });
    },
  );
  /** 62k: each queued Import one step on — importing, then imported. */
  const advance = () => {
    for (const [id, standing] of closeStates) {
      const slug = "pulled-pork-the-modern-proper";
      closeStates.set(id, { ...standing, state: "applied", appliedSlug: slug });
    }
    for (const [call, state] of states) {
      if (state !== "queued") continue;
      if (!decided[call]?.importing) {
        decided[call] = { ...decided[call], importing: true };
        continue;
      }
      const { importing: _done, ...rest } = decided[call];
      decided[call] = rest;
      states.set(call, "applied");
    }
  };
  /** 62k review 2: hold the next review POST's answer until released. */
  const holdNextPost = () => {
    let release = () => {};
    postGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return release;
  };
  return {
    posted,
    written,
    states,
    reviewReads: () => reviewReads,
    advance,
    holdNextPost,
  };
}

/* Three held imports' worth of online run (two picks held, one close). */
const ONLINE: RunStub = {
  id: "01JD51D0NL1NE0000000000001",
  prompt: "3 pulled pork recipes I don't already have",
  intent: {
    id: "online",
    by: "rules",
    why: "you asked for recipes you don't have",
  },
  held: [
    {
      id: "call_plan_6",
      tool: "recipe_import",
      phrase: "Import a recipe from recipetineats.com",
      input: { url: "https://www.recipetineats.com/pulled-pork/" },
      held: {
        url: "https://www.recipetineats.com/pulled-pork/",
        slug: "easy-slow-cooker-bbq-pulled-pork",
        name: "Easy slow cooker BBQ pulled pork",
      },
    },
    {
      id: "call_plan_7",
      tool: "recipe_import",
      phrase: "Import a recipe from seriouseats.com",
      input: {
        url: "https://www.seriouseats.com/easy-oven-pulled-pork-recipe",
      },
      held: {
        url: "https://www.seriouseats.com/easy-oven-pulled-pork-recipe",
        slug: "easy-oven-pulled-pork",
        name: "Easy Oven Pulled Pork",
        notesOnApproval: true,
      },
    },
  ],
  outcome: {
    kind: "online",
    subject: "pulled pork",
    count: 3,
    proposed: [
      {
        url: "https://www.recipetineats.com/pulled-pork/",
        name: "Easy slow cooker BBQ pulled pork",
        slug: "easy-slow-cooker-bbq-pulled-pork",
        why: "Slow cooker, homemade BBQ sauce: not like any of yours.",
      },
      {
        url: "https://www.seriouseats.com/easy-oven-pulled-pork-recipe",
        name: "Easy Oven Pulled Pork",
        slug: "easy-oven-pulled-pork",
        why: "An overnight oven method with a mustard-vinegar sauce.",
      },
    ],
    close: [
      {
        url: "https://themodernproper.com/pulled-pork",
        name: "Pulled Pork",
        like: { slug: "existing-recipe", name: "Existing Recipe" },
      },
    ],
    had: [],
    yours: [{ slug: "existing-recipe", name: "Existing Recipe" }],
  },
  close: [
    {
      url: "https://themodernproper.com/pulled-pork",
      call: {
        id: "close:pulled-pork",
        tool: "recipe_import",
        phrase: "Import “Pulled Pork” from themodernproper.com",
        input: { url: "https://themodernproper.com/pulled-pork" },
        held: {
          url: "https://themodernproper.com/pulled-pork",
          name: "Pulled Pork",
          slug: "pulled-pork",
        },
        state: "pending",
      },
      offer: {
        site: "The Modern Proper",
        clash: true,
        named: {
          name: "Pulled Pork (The Modern Proper)",
          slug: "pulled-pork-the-modern-proper",
        },
        plain: {
          name: "Pulled Pork",
          slug: "pulled-pork-themodernproper",
          taken: { slug: "pulled-pork", name: "Pulled Pork" },
        },
      },
    },
  ],
  answer: [
    "2 of 3 new “pulled pork” recipes, held for your OK:",
    "",
    "1. [Easy slow cooker BBQ pulled pork](https://www.recipetineats.com/pulled-pork/) — recipetineats.com",
    "2. [Easy Oven Pulled Pork](https://www.seriouseats.com/easy-oven-pulled-pork-recipe) — seriouseats.com",
    "",
    "**Heads up:** I found 2 of the 3 you asked for that you don't already have.",
  ].join("\n"),
  lines: [
    { step: "agent.start" },
    { step: "llm.intent", data: { task: "read the ask", model: "qwen3.5:9b" } },
    { step: "recipe_search", data: { id: "call_plan_1", plan: true } },
    { step: "web_search", data: { id: "call_plan_2", plan: true } },
    { step: "web_search", data: { id: "call_plan_3", plan: true } },
    { step: "page_inspect", data: { id: "call_plan_4", plan: true } },
    { step: "page_inspect", data: { id: "call_plan_5", plan: true } },
    { step: "recipe_import", data: { id: "call_plan_6", plan: true } },
    { step: "recipe_import", data: { id: "call_plan_7", plan: true } },
  ],
};

/*
 * 57d: a follow-up to ONLINE ("I'd like ones made in the oven", sent with no
 * intent) searched again: a fresh online outcome — two new picks held, the
 * two ONLINE showed left out and listed as shown before.
 */
const FOLLOW: RunStub = {
  id: "01JD57D0FOLLOW000000000001",
  prompt: "I'd like ones made in the oven",
  intent: {
    id: "online",
    by: "follow-up",
    why: "a follow-up to a search online: a new selection",
  },
  continues: ONLINE,
  held: [
    {
      id: "call_plan_14",
      tool: "recipe_import",
      phrase: "Import a recipe from simplyrecipes.com",
      input: { url: "https://www.simplyrecipes.com/oven-pulled-pork/" },
      held: {
        url: "https://www.simplyrecipes.com/oven-pulled-pork/",
        slug: "oven-pulled-pork",
        name: "Oven Pulled Pork",
      },
    },
    {
      id: "call_plan_15",
      tool: "recipe_import",
      phrase: "Import a recipe from budgetbytes.com",
      input: { url: "https://www.budgetbytes.com/smoky-oven-pulled-pork/" },
      held: {
        url: "https://www.budgetbytes.com/smoky-oven-pulled-pork/",
        slug: "smoky-oven-pulled-pork",
        name: "Smoky Oven Pulled Pork",
      },
    },
  ],
  outcome: {
    kind: "online",
    subject: "pulled pork",
    count: 3,
    constraints: ["made in the oven"],
    proposed: [
      {
        url: "https://www.simplyrecipes.com/oven-pulled-pork/",
        name: "Oven Pulled Pork",
        slug: "oven-pulled-pork",
        call: "call_plan_14",
        meets: ["made in the oven"],
        misses: [],
      },
      {
        url: "https://www.budgetbytes.com/smoky-oven-pulled-pork/",
        name: "Smoky Oven Pulled Pork",
        slug: "smoky-oven-pulled-pork",
        call: "call_plan_15",
        meets: ["made in the oven"],
        misses: [],
      },
    ],
    close: [],
    had: [],
    followUp: {
      after: ONLINE.prompt,
      shown: [
        {
          url: "https://www.recipetineats.com/pulled-pork/",
          name: "Easy slow cooker BBQ pulled pork",
          slug: "easy-slow-cooker-bbq-pulled-pork",
        },
        {
          url: "https://www.seriouseats.com/easy-oven-pulled-pork-recipe",
          name: "Easy Oven Pulled Pork",
          slug: "easy-oven-pulled-pork",
        },
      ],
    },
  },
  answer: [
    "Searched again, leaving out the 2 recipes shown before.",
    "",
    "2 of 3 new “pulled pork” recipes, held for your OK:",
    "",
    "1. [Oven Pulled Pork](https://www.simplyrecipes.com/oven-pulled-pork/) — simplyrecipes.com. Meets “made in the oven”.",
    "2. [Smoky Oven Pulled Pork](https://www.budgetbytes.com/smoky-oven-pulled-pork/) — budgetbytes.com. Meets “made in the oven”.",
    "",
    "**Heads up:** I found 2 of the 3 you asked for that you don't already have.",
  ].join("\n"),
  lines: [
    { step: "agent.start" },
    { step: "llm.intent", data: { task: "read the ask", model: "qwen3.5:9b" } },
    { step: "recipe_search", data: { id: "call_plan_8", plan: true } },
    { step: "web_search", data: { id: "call_plan_9", plan: true } },
    { step: "web_search", data: { id: "call_plan_10", plan: true } },
    { step: "page_inspect", data: { id: "call_plan_11", plan: true } },
    { step: "page_inspect", data: { id: "call_plan_12", plan: true } },
    {
      step: "llm.intent",
      data: { task: "check the recipes against the ask", model: "qwen3.5:9b" },
    },
    { step: "recipe_import", data: { id: "call_plan_14", plan: true } },
    { step: "recipe_import", data: { id: "call_plan_15", plan: true } },
  ],
};

/*
 * 58d (D11): FOLLOW as 58d stores it — its wishes as objects: the
 * follow-up's own added (must), the first ask's "no dairy" dropped by it.
 */
const WISHED: RunStub = {
  ...FOLLOW,
  id: "01JD58D0W1SHES000000000001",
  outcome: {
    ...(FOLLOW.outcome as Record<string, unknown>),
    wishes: [
      {
        id: "w2",
        text: "made in the oven",
        kind: "must",
        about: "other",
        by: "follow-up",
        state: "proposed-add",
      },
      {
        id: "w1",
        text: "no dairy",
        kind: "nice",
        about: "diet",
        value: { op: "not", item: "dairy" },
        by: "ask",
        state: "proposed-drop",
      },
    ],
  },
};

/*
 * 58e2: a whole-day plan as 58e1 stores it, with 58e2's `part` and
 * `basis`: two days of lunch and dinner for one person, Tuesday's lunch
 * Monday's chili, against two daily targets (Tuesday misses protein).
 */
const DAYS_WISHES = [
  {
    id: "w1",
    text: "about 2,000 calories a day",
    kind: "must",
    about: "nutrient",
    value: { op: "is", amount: 2000, unit: "kcal", nutrient: "kcal" },
    by: "ask",
  },
  {
    id: "w2",
    text: "at least 120 g protein",
    kind: "must",
    about: "nutrient",
    value: { op: "at least", amount: 120, unit: "g", nutrient: "protein" },
    by: "settings",
  },
  {
    id: "w3",
    text: "I skip breakfast",
    kind: "must",
    about: "slot",
    value: { op: "not", item: "breakfast" },
    by: "ask",
  },
  {
    id: "w4",
    text: "2 days",
    kind: "must",
    about: "days",
    value: { op: "is", amount: 2, unit: "days" },
    by: "ask",
  },
];

const daysOutcome = (dinner2: { slug: string; name: string }) => ({
  start: "2026-12-07",
  people: 1,
  slots: ["lunch", "dinner"],
  days: [
    {
      day: 1,
      date: "2026-12-07",
      weekday: "Mon",
      meals: [
        {
          meal: "lunch",
          dishes: [
            {
              slug: "beef-bowls",
              name: "Beef Bowls",
              portions: 1,
              cook: "c1",
              part: "dish",
            },
          ],
        },
        {
          meal: "dinner",
          dishes: [
            {
              slug: "chili",
              name: "Chili",
              portions: 1,
              cook: "c2",
              part: "main",
            },
            {
              slug: "cornbread",
              name: "Cornbread",
              portions: 1,
              cook: "c3",
              part: "side",
            },
          ],
        },
      ],
      totals: { kcal: 1950, protein: 124 },
      meets: { w1: true, w2: true },
    },
    {
      day: 2,
      date: "2026-12-08",
      weekday: "Tue",
      meals: [
        {
          meal: "lunch",
          dishes: [
            {
              slug: "chili",
              name: "Chili",
              portions: 1,
              from: "c2",
              part: "dish",
            },
          ],
        },
        {
          meal: "dinner",
          dishes: [{ ...dinner2, portions: 1, cook: "c4", part: "main" }],
        },
      ],
      totals: { kcal: 1980, protein: 98 },
      meets: { w1: true, w2: false },
    },
  ],
  cooks: [
    {
      id: "c1",
      slug: "beef-bowls",
      name: "Beef Bowls",
      day: 1,
      meal: "lunch",
      portions: 1,
      scale: "1/4",
    },
    {
      id: "c2",
      slug: "chili",
      name: "Chili",
      day: 1,
      meal: "dinner",
      portions: 2,
      scale: "1/3",
    },
    {
      id: "c3",
      slug: "cornbread",
      name: "Cornbread",
      day: 1,
      meal: "dinner",
      portions: 1,
    },
    { id: "c4", ...dinner2, day: 2, meal: "dinner", portions: 1 },
  ],
  wishes: DAYS_WISHES,
  targets: [
    {
      id: "w1",
      text: "about 2,000 calories a day",
      nutrient: "kcal",
      min: 1900,
      max: 2100,
      per: "day",
    },
    {
      id: "w2",
      text: "at least 120 g protein",
      nutrient: "protein",
      min: 120,
      per: "day",
    },
  ],
  shortfalls: [
    "Tue: 98 g protein, under the 120 g protein floor (at least 120 g protein).",
  ],
  assumed: ["I planned for 1 person (say “for 2” to change it)."],
  basis: {
    ask: "Plan 2 days: about 2,000 calories a day. I skip breakfast.",
    days: 2,
    start: "2026-12-07",
    slots: ["lunch", "dinner"],
    people: 1,
    leftovers: true,
    leftoverDays: 4,
    desserts: false,
    components: [],
  },
});

const daysItems = (dinner2: string) => [
  {
    recipe: "beef-bowls",
    label: "Mon · Lunch",
    day: 1,
    meal: "lunch",
    portions: 1,
    cook: "c1",
    scale: "1/4",
  },
  {
    recipe: "chili",
    label: "Mon · Dinner",
    day: 1,
    meal: "dinner",
    portions: 1,
    cook: "c2",
    scale: "1/3",
    note: "Cook 2 portions",
  },
  {
    recipe: "cornbread",
    label: "Mon · Dinner",
    day: 1,
    meal: "dinner",
    portions: 1,
    cook: "c3",
  },
  {
    recipe: "chili",
    label: "Tue · Lunch",
    day: 2,
    meal: "lunch",
    portions: 1,
    from: "c2",
    note: "Leftovers from Mon",
  },
  {
    recipe: dinner2,
    label: "Tue · Dinner",
    day: 2,
    meal: "dinner",
    portions: 1,
    cook: "c4",
  },
];

const DAYS: RunStub = {
  id: "01JD58E2DAYS0000000000001",
  prompt: "Plan 2 days: about 2,000 calories a day. I skip breakfast.",
  intent: { id: "plan", by: "rules", why: "it sounds like a plan" },
  held: [
    {
      id: "call_plan_2",
      tool: "group_create",
      phrase: "Make the meal plan “2 days from Dec 7”",
      input: {
        group: {
          name: "2 days from Dec 7",
          slug: "2-days-from-dec-7",
          kind: "meal-plan",
          date: "2026-12-07",
          items: daysItems("bo-ssam"),
        },
      },
      held: {},
    },
  ],
  outcome: {
    kind: "plan",
    name: "2 days from Dec 7",
    slug: "2-days-from-dec-7",
    tags: [],
    date: "2026-12-07",
    items: daysItems("bo-ssam").map((item) => ({
      slug: item.recipe,
      label: item.label,
      name: item.recipe,
      how: "picked",
    })),
    unresolved: [],
    ambiguous: [],
    empty: [],
    proposed: true,
    days: daysOutcome({ slug: "bo-ssam", name: "Bo Ssam" }),
  },
  answer: [
    "A meal plan, held for your OK: **2 days from Dec 7** — 2 days, lunch, dinner, for 1.",
    "",
    "**Heads up:**",
    "- Tue: 98 g protein, under the 120 g protein floor (at least 120 g protein).",
    "- I planned for 1 person (say “for 2” to change it).",
  ].join("\n"),
  lines: [
    { step: "llm.intent", data: { task: "read the days" } },
    { step: "group_create", data: { plan: true } },
  ],
};

/* 60a: a plan of dinners alone — the dinner share as a default chip, and
 * how many meals one cook feeds as a chip that shapes the plan. */
const SHARE_WISHES = [
  {
    id: "w1",
    text: "each cook should last 2 meals",
    kind: "must",
    about: "leftovers",
    by: "ask",
  },
  {
    id: "w2",
    text: "dinners with 600–800 calories",
    kind: "nice",
    about: "nutrient",
    value: {
      op: "between",
      amount: 600,
      upTo: 800,
      unit: "kcal",
      nutrient: "kcal",
    },
    by: "default",
  },
  {
    id: "w3",
    text: "2 days",
    kind: "must",
    about: "days",
    value: { op: "is", amount: 2, unit: "days" },
    by: "ask",
  },
];

const SHARE_ASSUMED =
  "Nothing set a calorie target, and dinner is the only meal planned, so I aimed each dinner at 600–800 kcal a person — its share of a 2,000 kcal day — as a nice-to-have: change it on its chip (or mark it Must), take the chip off for no target, or set your own in Settings › My days, where the default can be switched off.";
const SHARE_UNMET =
  "“dinners with 600–800 calories” (nice to have) isn't met at Tue dinner (540 kcal, 60 kcal under).";

const shareOutcome = () => {
  const base = daysOutcome({ slug: "bo-ssam", name: "Bo Ssam" });
  return {
    ...base,
    slots: ["dinner"],
    days: base.days.map((day) => ({
      ...day,
      meals: day.meals.filter((meal) => meal.meal === "dinner"),
      totals: { kcal: day.day === 1 ? 720 : 540 },
      meets: {},
    })),
    cooks: base.cooks.filter((cook) => cook.meal === "dinner"),
    wishes: SHARE_WISHES,
    targets: [
      {
        id: "w2",
        text: "dinners with 600–800 calories",
        nutrient: "kcal",
        min: 600,
        max: 800,
        per: "meal",
        meal: "dinner",
        kind: "nice",
      },
    ],
    shortfalls: [],
    unmet: [SHARE_UNMET],
    assumed: [SHARE_ASSUMED],
    basis: {
      ...base.basis,
      ask: "Plan 2 days of dinners, each cook should last 2 meals",
      slots: ["dinner"],
      mealsPerCook: 2,
    },
  };
};

const shareItems = () =>
  daysItems("bo-ssam").filter((item) => item.meal === "dinner");

const DAYS_SHARE: RunStub = {
  id: "01JD60ASHARE0000000000001",
  prompt: "Plan 2 days of dinners, each cook should last 2 meals",
  intent: { id: "plan", by: "rules", why: "it sounds like a plan" },
  held: [
    {
      id: "call_plan_60a",
      tool: "group_create",
      phrase: "Make the meal plan “2 days from Dec 7”",
      input: {
        group: {
          name: "2 days from Dec 7",
          slug: "2-days-from-dec-7",
          kind: "meal-plan",
          date: "2026-12-07",
          items: shareItems(),
        },
      },
      held: {},
    },
  ],
  outcome: {
    kind: "plan",
    name: "2 days from Dec 7",
    slug: "2-days-from-dec-7",
    tags: [],
    date: "2026-12-07",
    items: shareItems().map((item) => ({
      slug: item.recipe,
      label: item.label,
      name: item.recipe,
      how: "picked",
    })),
    unresolved: [],
    ambiguous: [],
    empty: [],
    proposed: true,
    days: shareOutcome(),
  },
  answer: [
    "A meal plan, held for your OK: **2 days from Dec 7** — 2 days, dinner, for 1.",
    "",
    "**Heads up:**",
    `- ${SHARE_UNMET}`,
    `- ${SHARE_ASSUMED}`,
  ].join("\n"),
  lines: [
    { step: "llm.intent", data: { task: "read the days" } },
    { step: "group_create", data: { plan: true } },
  ],
};

/* 58e2: a follow-up to DAYS, planned again: Tuesday's dinner swapped. */
const DAYS_FOLLOW: RunStub = {
  id: "01JD58E2DAYSF000000000001",
  prompt: "Swap Tuesday's dinner for something vegetarian",
  intent: {
    id: "plan",
    by: "follow-up",
    why: "a follow-up to a whole-day plan: the plan again, with your changes",
  },
  continues: DAYS,
  held: [
    {
      id: "call_plan_3",
      tool: "group_create",
      phrase: "Make the meal plan “2 days from Dec 7”",
      input: {
        group: {
          name: "2 days from Dec 7",
          slug: "2-days-from-dec-7",
          kind: "meal-plan",
          date: "2026-12-07",
          items: daysItems("lentil-curry"),
        },
      },
      held: {},
    },
  ],
  outcome: {
    ...(DAYS.outcome as Record<string, unknown>),
    items: daysItems("lentil-curry").map((item) => ({
      slug: item.recipe,
      label: item.label,
      name: item.recipe,
      how: "picked",
    })),
    days: {
      ...daysOutcome({ slug: "lentil-curry", name: "Lentil Curry" }),
      changes: ["Tue dinner: Bo Ssam → Lentil Curry"],
    },
  },
  answer: [
    "I planned it again with your changes, keeping every other meal as it was.",
    "",
    "A meal plan, held for your OK: **2 days from Dec 7** — 2 days, lunch, dinner, for 1.",
    "",
    "**What changed:**",
    "- Tue dinner: Bo Ssam → Lentil Curry",
  ].join("\n"),
  lines: [{ step: "group_create", data: { plan: true } }],
};
test.describe("Curator by intent", () => {
  test.beforeEach(async ({ request, resetData }) => {
    await resetData("one-recipe");
    await useModel(request, modelUrl, "qwen3.5:9b");
    asked.length = 0;
  });

  test.afterEach(async ({ request }) => {
    await useModel(request);
  });

  test("asks one question back, then again as another kind as a new run", async ({
    page,
  }) => {
    /* Who answers is a setting: the curator's own model first, the import
     * model, then Claude shown but not offered (no key). */
    await signInAndOpen(page, "/settings/tools");
    const models = page.getByTestId("curator-models");
    await expect(models.getByRole("radio")).toHaveCount(3);
    await expect(
      models.getByRole("radio", { name: /qwen3\.5:9b on this machine/ }),
    ).toBeChecked();
    await expect(models).toContainText(
      "Free · the curator's own model · no web search",
    );
    await expect(models).toContainText(
      "Free · the import model: best for reads and single imports · no web search",
    );
    await expect(
      models.getByRole("radio", { name: /Claude Sonnet 5 through the API/ }),
    ).toBeDisabled();
    await expect(
      page.getByTestId("curator-model-unavailable-claude"),
    ).toContainText(
      "Not set up here: add RECIPE_LLM_CLAUDE_API_KEY to this editor's editor/.env to offer it.",
    );
    /* 46d: Claude's newer web tools are not offered to a local model. */
    await expect(page.getByTestId("curator-newer-web-tools")).toHaveCount(0);
    const importModel = models.getByRole("radio", {
      name: /qwen3:8b on this machine/,
    });
    await expectHydrated(importModel);
    await importModel.check();
    await page
      .getByTestId("curator-model-setting")
      .getByRole("button", { name: "Save" })
      .click();
    await expect(page.getByTestId("curator-model-status")).toHaveText(
      "Saved: qwen3:8b answers the curator from now on.",
    );
    await page.goto("/curator?job=ask", { timeout: FIRST_VISIT });
    await expect(page.getByTestId("curator-who")).toContainText(
      "Answered by qwen3:8b on this machine, free.",
    );
    await expect(page.getByTestId("curator-intents")).toHaveCount(0);
    await expectHydrated(askBox(page));

    /* Words that don't say which kind: one question back, nothing sent. */
    await askBox(page).fill("Say hello");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    const which = page.getByTestId("curator-which");
    await expect(
      which.getByRole("heading", {
        name: "From your own recipes, or new ones online?",
      }),
    ).toBeFocused();
    await expect(which).toContainText("You asked: Say hello");
    expect(asked).toEqual([]);
    await axeClean(page);
    /* Back to the words, as they were. */
    await which.getByRole("button", { name: "Change the words" }).click();
    await expect(askBox(page)).toBeFocused();
    await expect(askBox(page)).toHaveValue("Say hello");
    await page.getByRole("button", { name: "Ask", exact: true }).click();

    /* "Something else" is the open loop's: the request says both. */
    const sent = page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/agent",
    );
    await which.getByRole("button", { name: "Something else" }).click();
    expect((await sent).postDataJSON()).toMatchObject({
      prompt: "Say hello",
      intent: "any",
      model: "import",
      hold: true,
    });
    await expect(page).toHaveURL(/\/curator\?run=[0-9A-Z]{26}$/, {
      timeout: FIRST_VISIT,
    });
    const first = new URL(page.url()).searchParams.get("run");
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    expect(asked).toEqual(["qwen3:8b: Say hello"]);

    /* The run says what it took, as a part to tap; the kinds are its panel. */
    await expect(page.getByTestId("curator-tile-kind")).toHaveText("Anything");
    await openKind(page);
    const ran = runIntents(page);
    await expect(ran.getByRole("group", { name: "Ask it as" })).toBeVisible();
    await expect(intentButton(ran, "Anything")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByTestId("curator-run-intents-why")).toContainText(
      "You picked Anything. Pick another to ask again as that.",
    );
    /* The open loop has no plan of steps: today's run view. */
    await expect(page.getByTestId("curator-plan")).toHaveCount(0);
    await axeClean(page);

    /* Another intent: the same ask, a new run (not a follow-up), its model kept. */
    const again = page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/agent",
    );
    const organize = intentButton(ran, "Organize and tag");
    await expectHydrated(organize);
    await organize.click();
    const body = (await again).postDataJSON() as Record<string, unknown>;
    expect(body).toMatchObject({
      prompt: "Say hello",
      intent: "organize",
      model: "import",
    });
    expect(body).not.toHaveProperty("runId");
    await expect
      .poll(() => new URL(page.url()).searchParams.get("run"), {
        timeout: FIRST_VISIT,
      })
      .not.toBe(first);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    await expect(page.getByTestId("curator-tile-kind")).toHaveText(
      "Tags and groups",
    );
    await expect(page.getByTestId("curator-ask")).toHaveCount(1);
  });

  test("how many is a part: changed with + and asked again, in the ask's own words", async ({
    page,
  }) => {
    await stubRun(page, ONLINE);
    const started: Record<string, unknown>[] = [];
    await page.route(
      (url) => url.pathname === "/api/agent",
      async (route: Route) => {
        if (route.request().method() !== "POST") {
          await route.fallback();
          return;
        }
        started.push(route.request().postDataJSON() as Record<string, unknown>);
        await route.fulfill({
          status: 409,
          json: { error: { code: "job_live", message: "Stub: not started." } },
        });
      },
    );
    await signInAndOpen(page, `/curator?run=${ONLINE.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    await openPart(page, "3 recipes");
    await partPanel(page).getByRole("button", { name: "More recipes" }).click();
    await expect(page.getByTestId("curator-tile-count")).toHaveText(
      "4 recipes",
    );
    await axeClean(page);
    await askAgain(page).click();
    await expect(reading(page).getByRole("alert")).toHaveText(
      "Stub: not started.",
    );
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({
      prompt: "4 pulled pork recipes I don't already have",
      intent: "online",
      hold: true,
    });
  });

  test("a search short of what was asked says who refused, and tries again on a press, on a phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const base = ONLINE.outcome as object;
    await stubRun(page, {
      ...ONLINE,
      outcome: {
        ...base,
        unresponsive: [
          { engine: "brave", reason: "Suspended: too many requests" },
        ],
        refusedSites: [{ site: "eatingwell.com", status: 402 }],
      },
      answer: `${ONLINE.answer} Brave (too many requests) refused some of my searches, so there may be more to find. eatingwell.com would not let me read its recipes.`,
    });
    const started: Record<string, unknown>[] = [];
    await page.route(
      (url) => url.pathname === "/api/agent",
      async (route) => {
        if (route.request().method() !== "POST") {
          await route.fallback();
          return;
        }
        started.push(route.request().postDataJSON() as Record<string, unknown>);
        await route.fulfill({
          status: 409,
          json: { error: { code: "job_live", message: "Stub: not started." } },
        });
      },
    );
    await signInAndOpen(page, `/curator?run=${ONLINE.id}`);
    await expect(page.getByTestId("curator-heads-up")).toContainText(
      "Brave (too many requests) refused some of my searches",
    );
    const again = page.getByTestId("curator-search-again");
    const button = again.getByRole("button", { name: "Try again for 1 more" });
    await expectHydrated(button);
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await button.click();
    /* A refusal shows by the button pressed, not up in "How I read it". */
    await expect(again.getByRole("alert")).toHaveText("Stub: not started.");
    await expect(reading(page).getByRole("alert")).toHaveCount(0);
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({
      prompt: "Find 1 more",
      runId: ONLINE.id,
      intent: "online",
    });
  });

  test("online: the held imports as cards, Import and Skip through the review", async ({
    page,
  }) => {
    const { posted } = await stubRun(page, ONLINE);
    await signInAndOpen(page, `/curator?run=${ONLINE.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });

    /* The intent, as the rules guessed it: a part, and its panel says why. */
    await expect(page.getByTestId("curator-tile-kind")).toHaveText(
      "New ones online",
    );
    await openKind(page);
    await expect(page.getByTestId("curator-run-intents-why")).toContainText(
      "Find new recipes online, guessed from your words: you asked for recipes you don't have.",
    );
    await axeClean(page);
    /* Escape closes it, focus back on the part. */
    await page.keyboard.press("Escape");
    await expect(partPanel(page)).toHaveCount(0);
    /* The plan's steps, every one accounted for. */
    const steps = page.getByTestId("curator-plan-step");
    await expect(steps).toHaveCount(7);
    await expect(page.locator('[data-step="web"]')).toHaveAttribute(
      "data-state",
      "done",
    );
    await expect(page.locator('[data-step="web"]')).toContainText("2 searches");
    await expect(page.locator('[data-step="pick"]')).toHaveAttribute(
      "data-state",
      "skipped",
    );
    await expect(page.locator('[data-step="hold"]')).toContainText("2 held");

    /* The cards: two new, marked as the model's, with the heads-up. */
    const results = page.getByTestId("curator-results");
    await expect(results).toHaveAttribute("data-kind", "online");
    await expect(results).toContainText(
      "2 of 3 new, held for your OK · 0 decided",
    );
    await expect(results.getByTestId("curator-suggested")).toHaveText(
      "suggested by qwen3.5:9b",
    );
    await expect(results.getByTestId("curator-heads-up")).toContainText(
      "I found 2 of the 3 you asked for",
    );
    const cards = results.getByTestId("curator-online-card");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText(
      "Easy slow cooker BBQ pulled pork",
    );
    await expect(cards.nth(0)).toContainText("recipetineats.com/pulled-pork");
    await expect(cards.nth(0)).toContainText("Slow cooker, homemade BBQ sauce");
    await expect(cards.nth(1)).toContainText(
      "its notes are read when you approve it",
    );
    /* Close to yours: marked, not held, one press away if wanted. */
    const close = results.getByTestId("curator-close-card");
    await expect(close).toContainText("Close to yours");
    await expect(close).toContainText("Like your Existing Recipe.");
    await expect(
      close.getByRole("button", { name: /^Import it anyway\W+Pulled Pork$/ }),
    ).toBeEnabled();
    await expect(
      close.getByRole("checkbox", { name: /^Add the site's name/ }),
    ).toBeChecked();
    await expect(
      results.getByTestId("curator-you-have").getByRole("link", {
        name: "Existing Recipe",
      }),
    ).toHaveAttribute("href", "/recipe/existing-recipe");
    /* The cards apply the held imports: no second panel for them. */
    await expect(page.getByTestId("curator-review")).toHaveCount(0);
    /* The answer in words is a click away. */
    await expect(page.getByTestId("curator-answer-words")).toBeAttached();
    await axeClean(page);
    await snapshotMain(page, "curator-online-cards.png");

    /* Import the first: one decision, applied; focus on what it says. */
    const importFirst = cards
      .nth(0)
      .getByRole("button", { name: "Import Easy slow cooker BBQ pulled pork" });
    await expectHydrated(importFirst);
    await importFirst.click();
    const firstState = cards.nth(0).getByTestId("curator-card-state");
    await expect(firstState).toHaveText("Imported. Open it");
    await expect(firstState).toBeFocused();
    await expect(
      firstState.getByRole("link", { name: "Open it" }),
    ).toHaveAttribute("href", "/recipe/easy-slow-cooker-bbq-pulled-pork");
    /* Skip the second. */
    await cards
      .nth(1)
      .getByRole("button", { name: "Skip Easy Oven Pulled Pork" })
      .click();
    await expect(cards.nth(1).getByTestId("curator-card-state")).toHaveText(
      "Skipped by you — nothing written.",
    );
    expect(posted).toEqual([
      { decisions: [{ call: "call_plan_6", apply: true, queue: true }] },
      { decisions: [{ call: "call_plan_7", apply: false }] },
    ]);
    await expect(results).toContainText("2 decided");
    await expect(cards.getByRole("button")).toHaveCount(0);
    await axeClean(page);
  });

  test("Import it anyway: one press on a phone, with the site's name on the end, and yours left alone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { posted, advance } = await stubRun(page, ONLINE);
    await signInAndOpen(page, `/curator?run=${ONLINE.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    const close = page.getByTestId("curator-close-card");
    const box = close.getByRole("checkbox", { name: /^Add the site's name/ });
    const press = close.getByRole("button", { name: /^Import it anyway/ });
    await expectHydrated(press);

    /* What it would be called is said before the press. */
    await expect(box).toBeChecked();
    await expect(close).toContainText("Pulled Pork (The Modern Proper)");
    await box.click();
    await expect(close.getByTestId("import-anyway-address")).toHaveText(
      "Yours stays as it is. This one is saved at its own address, “pulled-pork-themodernproper”.",
    );
    await close.getByText("Add the site's name").click();
    await expect(box).toBeChecked();
    expect((await press.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await axeClean(page);

    /* One press, still on this page. */
    await press.click();
    const state = close.getByTestId("import-anyway-state");
    await expect(state).toHaveText(
      "Queued. It goes on if you leave this page. To be saved as “Pulled Pork (The Modern Proper)”.",
    );
    await expect(state).toBeFocused();
    await expect(close.getByRole("button")).toHaveCount(0);
    expect(posted).toEqual([
      {
        decisions: [
          {
            call: "close:pulled-pork",
            apply: true,
            queue: true,
            siteName: true,
            slug: "pulled-pork-the-modern-proper",
          },
        ],
      },
    ]);
    expect(new URL(page.url()).pathname).toBe("/curator");
    advance();
    await expect(state).toContainText(
      "Imported as “Pulled Pork (The Modern Proper)”.",
    );
    await expect(state.getByRole("link", { name: /^Open it/ })).toHaveAttribute(
      "href",
      "/recipe/pulled-pork-the-modern-proper",
    );
  });

  test("62k: Import on two cards queues both at once; they import with the page closed and show Imported after a reload", async ({
    page,
  }) => {
    const { posted, advance, holdNextPost } = await stubRun(page, ONLINE, {
      queueImports: true,
    });
    await signInAndOpen(page, `/curator?run=${ONLINE.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    const results = page.getByTestId("curator-results");
    const cards = results.getByTestId("curator-online-card");
    await expect(cards).toHaveCount(2);
    const first = cards.nth(0);
    const second = cards.nth(1);
    const importFirst = first.getByRole("button", {
      name: "Import Easy slow cooker BBQ pulled pork",
    });
    const importSecond = second.getByRole("button", {
      name: "Import Easy Oven Pulled Pork",
    });
    await expectHydrated(importFirst);

    /* Click one, then the other: the second never waits for the first —
     * its answer held back, the first still says Queuing… */
    const releaseFirst = holdNextPost();
    await importFirst.click();
    await expect(importFirst).toHaveText("Queuing…");
    await expect(importFirst).toBeDisabled();
    await expect(importSecond).toBeEnabled();
    await importSecond.click();
    await expect.poll(() => posted.length).toBe(2);
    await expect(importFirst).toHaveText("Queuing…");
    releaseFirst();
    const firstState = first.getByTestId("curator-card-state");
    const secondState = second.getByTestId("curator-card-state");
    await expect(firstState).toContainText(
      "Queued. It goes on if you leave this page.",
    );
    await expect(secondState).toContainText(
      "Queued. It goes on if you leave this page.",
    );
    /* Each card says its own state, politely. */
    await expect(firstState).toHaveAttribute("aria-live", "polite");
    await expect(secondState).toHaveAttribute("aria-live", "polite");
    await expect(first.getByTestId("curator-chip")).toHaveText("Queued");
    /* Queued once: no button left to click twice, and Import all is gone. */
    await expect(cards.getByRole("button")).toHaveCount(0);
    await expect(page.getByTestId("curator-import-all")).toHaveCount(0);
    await expect(
      firstState.getByRole("link", { name: /^Its job/ }),
    ).toHaveAttribute("href", "/jobs/01JD62K0J0B000000000000006");
    expect(posted).toEqual([
      { decisions: [{ call: "call_plan_6", apply: true, queue: true }] },
      { decisions: [{ call: "call_plan_7", apply: true, queue: true }] },
    ]);
    await expect(results).toContainText("2 decided · 2 queued");
    await axeClean(page);

    /* The page reads the jobs on its own: Importing… */
    advance();
    await expect(firstState).toContainText("Importing…", { timeout: 10_000 });
    await expect(secondState).toContainText("Importing…");
    await expect(firstState).toHaveAttribute("data-importing", "true");

    /* Walk away and come back: the state is the server's. */
    await page.reload();
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    await expect(firstState).toContainText("Importing…");
    await expect(secondState).toContainText("Importing…");

    /* Both land, with nothing more clicked. */
    advance();
    await expect(firstState).toHaveText("Imported. Open it", {
      timeout: 10_000,
    });
    await expect(secondState).toHaveText("Imported. Open it", {
      timeout: 10_000,
    });
    await expect(
      firstState.getByRole("link", { name: "Open it" }),
    ).toHaveAttribute("href", "/recipe/easy-slow-cooker-bbq-pulled-pork");
    expect(posted).toHaveLength(2);
    await axeClean(page);
  });

  test("62k: Import all queues every held import in one decision", async ({
    page,
  }) => {
    const { posted } = await stubRun(page, ONLINE, { queueImports: true });
    await signInAndOpen(page, `/curator?run=${ONLINE.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    const all = page.getByTestId("curator-import-all");
    const importAll = all.getByRole("button", { name: "Import all" });
    await expectHydrated(importAll);
    await expect(all).toContainText("Queues the 2 imports still held.");
    await importAll.click();
    const said = page.getByTestId("curator-import-all-status");
    await expect(said).toHaveText("Queued 2 imports.");
    await expect(said).toBeFocused();
    await expect(importAll).toHaveCount(0);
    const cards = page.getByTestId("curator-online-card");
    await expect(cards.nth(0).getByTestId("curator-card-state")).toContainText(
      "Queued.",
    );
    await expect(cards.nth(1).getByTestId("curator-card-state")).toContainText(
      "Queued.",
    );
    expect(posted).toEqual([
      {
        decisions: [
          { call: "call_plan_6", apply: true, queue: true },
          { call: "call_plan_7", apply: true, queue: true },
        ],
      },
    ]);
    await axeClean(page);
  });

  test("67r: a queued Import that lands fetches the search documents again, with no reload", async ({
    page,
  }) => {
    const { advance } = await stubRun(page, ONLINE, { queueImports: true });
    /* The content stamps: the editor's own, until the imports land — then
     * its recipes stamp moved, as the import's write would move it. */
    let landed = false;
    let versionReads = 0;
    await page.route("**/search/version", async (route) => {
      versionReads += 1;
      const response = await route.fetch();
      const { version } = (await response.json()) as { version: string };
      await route.fulfill({
        response,
        json: {
          version: landed
            ? version.replace(/recipes:[0-9a-f]+/, "recipes:000000000067")
            : version,
        },
      });
    });
    let corpusReads = 0;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/search/all") corpusReads += 1;
    });
    await signInAndOpen(page, `/curator?run=${ONLINE.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    /* ⌘K has read them once: a page reads none by loading. */
    await openPalette(page);
    await expect.poll(() => corpusReads).toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
    const all = page.getByTestId("curator-import-all");
    const importAll = all.getByRole("button", { name: "Import all" });
    await expectHydrated(importAll);
    const asked = versionReads;
    await importAll.click();
    await expect(page.getByTestId("curator-import-all-status")).toHaveText(
      "Queued 2 imports.",
    );
    /* The Save asked at once, and nothing had moved: no refetch. */
    await expect.poll(() => versionReads).toBeGreaterThan(asked);
    const before = corpusReads;
    await page.evaluate(() => {
      (window as unknown as { __sameTab?: boolean }).__sameTab = true;
    });

    landed = true;
    const landedAsked = versionReads;
    advance();
    advance();
    const cards = page.getByTestId("curator-online-card");
    await expect(cards.nth(0).getByTestId("curator-card-state")).toHaveText(
      "Imported. Open it",
      { timeout: 10_000 },
    );
    /* The queued path asked again when they landed, and ⌘K reads the corpus
     * again when it is next opened. */
    await expect.poll(() => versionReads).toBeGreaterThan(landedAsked);
    await openPalette(page);
    await expect.poll(() => corpusReads).toBeGreaterThan(before);
    expect(
      await page.evaluate(
        () => (window as unknown as { __sameTab?: boolean }).__sameTab,
      ),
    ).toBe(true);
  });

  test("57d: a follow-up to an online run searched again — new cards with links, the earlier picks shown before, no generic panel", async ({
    page,
  }) => {
    /* The first search's first pick was imported already; its second waits. */
    const { posted } = await stubRun(page, FOLLOW, {
      decided: { call_plan_6: { state: "applied" } },
    });
    await signInAndOpen(page, `/curator?run=${FOLLOW.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });

    /* Said as a new search; no intent row to ask again with. */
    await expect(page.getByTestId("curator-searched-again")).toHaveText(
      "Searched again: Find new recipes online, a new selection for your follow-up.",
    );
    await expect(page.getByTestId("curator-tile-kind")).toHaveCount(0);
    /* Both asks in the conversation, the follow-up as its own. */
    await expect(page.getByTestId("curator-segment")).toHaveCount(2);
    await expect(page.getByTestId("curator-ask").nth(1)).toContainText(
      "I'd like ones made in the oven",
    );
    /* The plan's steps, as a first search's. */
    await expect(page.getByTestId("curator-plan-step")).toHaveCount(7);

    /* The new selection as online cards: links, what each meets. */
    const results = page.getByTestId("curator-results");
    await expect(results).toHaveAttribute("data-kind", "online");
    await expect(results).toContainText(
      "Searched again · 2 of 3 new, held for your OK · 0 decided",
    );
    const fresh = results
      .getByRole("list", { name: "New recipes, held" })
      .getByTestId("curator-online-card");
    await expect(fresh).toHaveCount(2);
    await expect(fresh.nth(0)).toContainText("Oven Pulled Pork");
    await expect(fresh.nth(0)).toContainText(
      "simplyrecipes.com/oven-pulled-pork",
    );
    await expect(fresh.nth(0).getByTestId("curator-meets")).toContainText(
      "made in the oven",
    );

    /* What the first search showed: left out, still yours to decide. */
    const before = results.getByTestId("curator-shown-before");
    await expect(before).toContainText(
      "Shown before · left out of this search",
    );
    const shown = before.getByTestId("curator-online-card");
    await expect(shown).toHaveCount(2);
    await expect(shown.nth(0)).toContainText(
      "Easy slow cooker BBQ pulled pork",
    );
    await expect(shown.nth(0)).toHaveAttribute("data-state", "applied");
    await expect(shown.nth(1)).toContainText("Easy Oven Pulled Pork");
    await expect(shown.nth(1)).toHaveAttribute("data-state", "pending");

    /* Every held import is a card's: no generic review panel. */
    await expect(page.getByTestId("curator-review")).toHaveCount(0);
    /* Only the follow-up's answer is folded behind the cards. */
    await expect(page.getByTestId("curator-answer-words")).toHaveCount(1);
    await axeClean(page);

    /* Import a new one: its own call, held until this click. */
    const importIt = fresh
      .nth(0)
      .getByRole("button", { name: "Import Oven Pulled Pork" });
    await expectHydrated(importIt);
    await importIt.click();
    await expect(fresh.nth(0).getByTestId("curator-card-state")).toHaveText(
      "Imported. Open it",
    );
    /* And skip the earlier one that waited. */
    await shown
      .nth(1)
      .getByRole("button", { name: "Skip Easy Oven Pulled Pork" })
      .click();
    await expect(shown.nth(1).getByTestId("curator-card-state")).toHaveText(
      "Skipped by you — nothing written.",
    );
    expect(posted).toEqual([
      { decisions: [{ call: "call_plan_14", apply: true, queue: true }] },
      { decisions: [{ call: "call_plan_7", apply: false }] },
    ]);
  });

  test("58d: the wishes as parts — a follow-up's proposals marked, edit, keep, add, and Ask again sends them", async ({
    page,
  }) => {
    await stubRun(page, WISHED, {
      decided: { call_plan_6: { state: "applied" } },
    });
    /* Ask again's POST: kept, and refused, so the page stays on this run. */
    const started: Record<string, unknown>[] = [];
    await page.route(
      (url) => url.pathname === "/api/agent",
      async (route: Route) => {
        if (route.request().method() !== "POST") {
          await route.fallback();
          return;
        }
        started.push(route.request().postDataJSON() as Record<string, unknown>);
        await route.fulfill({
          status: 409,
          json: { error: { code: "job_live", message: "Stub: not started." } },
        });
      },
    );
    await signInAndOpen(page, `/curator?run=${WISHED.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });

    await expect(reading(page)).toContainText(
      "How I read it. Tap a part to change it. Your follow-up changed the marked ones.",
    );
    const chips = wishParts(page);
    await expect(chips).toHaveCount(2);
    /* The follow-up's own wish: added, must, the run used it. */
    await expect(chips.nth(0)).toHaveAttribute("data-state", "proposed-add");
    await expect(chips.nth(0)).toContainText("added by your follow-up");
    await expect(chips.nth(0).getByTestId("curator-wish-must")).toHaveText(
      "must",
    );
    /* The first ask's, dropped: struck through, one click from coming back. */
    await expect(chips.nth(1)).toHaveAttribute("data-state", "proposed-drop");
    await expect(chips.nth(1).locator("del")).toHaveText("no dairy");
    /* Nothing changed yet: nothing to ask again with. */
    await expect(askAgain(page)).toHaveCount(0);
    /* Each card still says what it meets. */
    await expect(
      page
        .getByTestId("curator-online-card")
        .first()
        .getByTestId("curator-meets"),
    ).toContainText("made in the oven");
    await axeClean(page);

    /* A part's words: Enter keeps them, focus back on the part. */
    await openPart(page, /made in the oven/);
    const field = partPanel(page).getByRole("textbox", {
      name: "In your words",
    });
    await field.fill("made in a dutch oven");
    await axeClean(page);
    await field.press("Enter");
    await expect(
      reading(page).getByRole("button", { name: /^made in a dutch oven/ }),
    ).toBeFocused();
    /* Keep the dropped one; add a nice-to-have. */
    await openPart(page, /no dairy/);
    await partPanel(page)
      .getByRole("button", { name: "Keep it: “no dairy”" })
      .click();
    await openPart(page, "Add");
    const added = partPanel(page).getByRole("textbox", { name: "What else?" });
    await expect(added).toBeFocused();
    await added.fill("under 30 minutes");
    await page
      .getByTestId("curator-wish-add")
      .getByRole("button", { name: "Must", exact: true })
      .click();
    await added.press("Enter");
    await expect(chips).toHaveCount(3);
    await expect(chips.nth(2)).toHaveAttribute("data-kind", "nice");
    await axeClean(page);

    /* Ask again: the follow-up's ask after the run it followed, an online
     * search with these wishes as written. */
    await askAgain(page).click();
    await expect(reading(page).getByRole("alert")).toHaveText(
      "Stub: not started.",
    );
    expect(started).toEqual([
      {
        prompt: FOLLOW.prompt,
        runId: ONLINE.id,
        intent: "online",
        wishes: [
          { id: "w2", text: "made in a dutch oven", kind: "must", by: "you" },
          { id: "w1", text: "no dairy", kind: "nice", by: "ask" },
          { id: "you-1", text: "under 30 minutes", kind: "nice", by: "you" },
        ],
        hold: true,
      },
    ]);
  });

  test("58e2: a whole-day plan as a day grid — headers, cells, totals marked, parts from My days, and Ask again plans again", async ({
    page,
  }) => {
    await stubRun(page, DAYS);
    const started: Record<string, unknown>[] = [];
    await page.route(
      (url) => url.pathname === "/api/agent",
      async (route: Route) => {
        if (route.request().method() !== "POST") {
          await route.fallback();
          return;
        }
        started.push(route.request().postDataJSON() as Record<string, unknown>);
        await route.fulfill({
          status: 409,
          json: { error: { code: "job_live", message: "Stub: not started." } },
        });
      },
    );
    await signInAndOpen(page, `/curator?run=${DAYS.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });

    const card = page.getByTestId("curator-plan-card");
    const grid = card.getByRole("table");
    /* A real table: days across, meals down, the totals in its footer. */
    await expect(
      grid.getByRole("columnheader", { name: /^Mon/ }),
    ).toBeVisible();
    await expect(
      grid.getByRole("columnheader", { name: /^Tue/ }),
    ).toBeVisible();
    await expect(grid.getByRole("rowheader", { name: "Lunch" })).toBeVisible();
    await expect(grid.getByRole("rowheader", { name: "Dinner" })).toBeVisible();
    const cell = (day: number, meal: string) =>
      card.locator(
        `[data-testid="curator-plan-cell"][data-day="${day}"][data-meal="${meal}"]`,
      );
    await expect(cell(1, "dinner")).toContainText("Chili");
    await expect(cell(1, "dinner")).toContainText("×2 portions");
    await expect(cell(1, "dinner")).toContainText("Cornbread");
    await expect(cell(2, "lunch")).toContainText("from Mon's Chili");
    await expect(
      cell(2, "dinner").getByRole("link", { name: "Bo Ssam" }),
    ).toHaveAttribute("href", "/recipe/bo-ssam");
    /* Each targeted nutrient marked, by shape and words, not colour alone. */
    const protein = card.locator(
      '[data-testid="curator-plan-total"][data-nutrient="protein"]',
    );
    await expect(protein.getByRole("rowheader")).toHaveText("Protein");
    const marks = protein.getByTestId("curator-plan-meets");
    await expect(marks.nth(0)).toHaveAttribute("data-met", "true");
    await expect(marks.nth(0)).toContainText("meets “at least 120 g protein”");
    await expect(marks.nth(1)).toHaveAttribute("data-met", "false");
    await expect(marks.nth(1)).toContainText("misses “at least 120 g protein”");
    /* Below: the cooking, the shortfall and what was assumed — said once. */
    await expect(card.getByTestId("curator-plan-cooking")).toContainText(
      "Mon: Beef Bowls ×1 portion (scale 1/4); Chili ×2 portions (scale 1/3)",
    );
    await expect(card.getByTestId("curator-plan-shortfalls")).toContainText(
      "Tue: 98 g protein",
    );
    await expect(card.getByTestId("curator-plan-assumed")).toContainText(
      "I planned for 1 person",
    );
    await expect(page.getByLabel("Heads up")).toHaveCount(0);
    await axeClean(page);

    /* The parts: 59c (Dc7) — a target has its Must toggle; the meals and
     * the days shape the plan and have none; My days' target says so. */
    await expect(wishParts(page)).toHaveCount(4);
    await expect(
      wishParts(page).filter({ hasText: "at least 120 g protein" }),
    ).toContainText("from My days");
    await openPart(page, /^I skip breakfast/);
    await expect(partPanel(page).getByTestId("curator-wish-shapes")).toHaveText(
      "This shapes the plan itself.",
    );
    await expect(
      partPanel(page).getByRole("button", { name: /^Must/ }),
    ).toHaveCount(0);
    /* The days are a number: − and +, and back again. */
    await openPart(page, /^2 days/);
    await expect(partPanel(page).getByRole("textbox")).toHaveCount(0);
    await partPanel(page).getByRole("button", { name: "More days" }).click();
    await expect(wishParts(page).filter({ hasText: "3 days" })).toHaveCount(1);
    await axeClean(page);
    await reading(page).getByRole("button", { name: "Put it back" }).click();
    await expect(wishParts(page).filter({ hasText: "2 days" })).toHaveCount(1);
    /* The protein floor made nice to have: weighed, not held. */
    await openPart(page, /at least 120 g protein/);
    const mustProtein = partPanel(page).getByRole("button", {
      name: "Must: at least 120 g protein",
    });
    await expect(mustProtein).toHaveAttribute("aria-pressed", "true");
    await mustProtein.click();
    await expect(mustProtein).toHaveAttribute("aria-pressed", "false");
    await axeClean(page);
    /* One added, then Ask again: the same ask, planned again. */
    await openPart(page, "Add");
    const field = partPanel(page).getByRole("textbox", { name: "What else?" });
    await expect(field).toBeFocused();
    await field.fill("no fish");
    await field.press("Enter");
    await askAgain(page).click();
    await expect(reading(page).getByRole("alert")).toHaveText(
      "Stub: not started.",
    );
    expect(started).toEqual([
      {
        prompt: DAYS.prompt,
        intent: "plan",
        wishes: [
          ...DAYS_WISHES.map(({ id, text, kind, by }) => ({
            id,
            text,
            /* 59c: the toggled chip, nice — My days' still. */
            kind: id === "w2" ? "nice" : kind,
            by,
          })),
          { id: "you-1", text: "no fish", kind: "must", by: "you" },
        ],
        hold: true,
      },
    ]);
  });

  test("60a: a dinners-only plan's share is a default part with Must, its miss said; the meals a cook feeds shape the plan; Ask again sends both", async ({
    page,
  }) => {
    await stubRun(page, DAYS_SHARE);
    const started: Record<string, unknown>[] = [];
    await page.route(
      (url) => url.pathname === "/api/agent",
      async (route: Route) => {
        if (route.request().method() !== "POST") {
          await route.fallback();
          return;
        }
        started.push(route.request().postDataJSON() as Record<string, unknown>);
        await route.fulfill({
          status: 409,
          json: { error: { code: "job_live", message: "Stub: not started." } },
        });
      },
    );
    await signInAndOpen(page, `/curator?run=${DAYS_SHARE.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });

    const card = page.getByTestId("curator-plan-card");
    await expect(
      card.getByRole("table").getByRole("rowheader", { name: "Dinner" }),
    ).toBeVisible();
    await expect(
      card.getByRole("table").getByRole("rowheader", { name: "Lunch" }),
    ).toHaveCount(0);
    /* The dinner off its share, said as nice to have; the share, assumed. */
    await expect(card.getByTestId("curator-plan-unmet")).toContainText(
      "isn't met at Tue dinner (540 kcal, 60 kcal under)",
    );
    await expect(card.getByTestId("curator-plan-assumed")).toContainText(
      "I aimed each dinner at 600–800 kcal a person",
    );

    /* The share: a target, so Must (off: nice), and marked default. */
    await expect(
      wishParts(page)
        .filter({ hasText: "dinners with 600–800 calories" })
        .getByTestId("curator-wish-default"),
    ).toHaveText("default");
    /* The meals a cook feeds shape the plan: no Must, said. */
    await openPart(page, /^each cook should last 2 meals/);
    await expect(partPanel(page).getByTestId("curator-wish-shapes")).toHaveText(
      "This shapes the plan itself.",
    );
    await expect(
      partPanel(page).getByRole("button", { name: /^Must/ }),
    ).toHaveCount(0);
    await axeClean(page);

    /* The share made a must, then Ask again. */
    await openPart(page, /^dinners with 600–800 calories/);
    const mustShare = partPanel(page).getByRole("button", {
      name: "Must: dinners with 600–800 calories",
    });
    await expect(mustShare).toHaveAttribute("aria-pressed", "false");
    await mustShare.click();
    await expect(mustShare).toHaveAttribute("aria-pressed", "true");
    await askAgain(page).click();
    await expect(reading(page).getByRole("alert")).toHaveText(
      "Stub: not started.",
    );
    expect(started).toEqual([
      {
        prompt: DAYS_SHARE.prompt,
        intent: "plan",
        wishes: [
          {
            id: "w1",
            text: "each cook should last 2 meals",
            kind: "must",
            by: "ask",
          },
          /* 59c: a toggled default chip is the person's. */
          {
            id: "w2",
            text: "dinners with 600–800 calories",
            kind: "must",
            by: "you",
          },
          { id: "w3", text: "2 days", kind: "must", by: "ask" },
        ],
        hold: true,
      },
    ]);
    await axeClean(page);
  });

  test("58e2: a follow-up planned again says what changed, and its Ask again follows the plan before", async ({
    page,
  }) => {
    await stubRun(page, DAYS_FOLLOW);
    const started: Record<string, unknown>[] = [];
    await page.route(
      (url) => url.pathname === "/api/agent",
      async (route: Route) => {
        if (route.request().method() !== "POST") {
          await route.fallback();
          return;
        }
        started.push(route.request().postDataJSON() as Record<string, unknown>);
        await route.fulfill({
          status: 409,
          json: { error: { code: "job_live", message: "Stub: not started." } },
        });
      },
    );
    await signInAndOpen(page, `/curator?run=${DAYS_FOLLOW.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    const changes = page.getByTestId("curator-plan-changes");
    await expect(
      changes.getByRole("heading", { name: "What changed" }),
    ).toBeVisible();
    await expect(changes.getByTestId("curator-plan-change")).toHaveText([
      "Tue dinner: Bo Ssam → Lentil Curry",
    ]);
    await expect(
      page.locator(
        '[data-testid="curator-plan-cell"][data-day="2"][data-meal="dinner"]',
      ),
    ).toContainText("Lentil Curry");
    await axeClean(page);
    await openPart(page, /^2 days/);
    await partPanel(page)
      .getByRole("button", { name: "Remove “2 days”" })
      .click();
    await askAgain(page).click();
    await expect(reading(page).getByRole("alert")).toHaveText(
      "Stub: not started.",
    );
    expect(started).toEqual([
      {
        prompt: DAYS_FOLLOW.prompt,
        runId: DAYS.id,
        intent: "plan",
        wishes: DAYS_WISHES.filter((wish) => wish.id !== "w4").map(
          ({ id, text, kind, by }) => ({ id, text, kind, by }),
        ),
        hold: true,
      },
    ]);
  });
  test("a run with review notes: Reviewed by Claude Code, newest first, as plain text", async ({
    page,
  }) => {
    await stubRun(page, {
      ...ONLINE,
      reviewNotes: [
        {
          id: "01JD51E2NOTE0000000000000A",
          by: "claude-code",
          at: iso(3_600),
          verdict: "approved",
          text: "Approved both imports.\nThe oven one is the better pick.",
        },
        {
          id: "01JD51E2NOTE0000000000000B",
          by: "claude-code",
          at: iso(7_200),
          verdict: "miss",
          text: "Close-to-yours missed a <b>near duplicate</b>: see https://example.com/x",
          cases: ["pulled-pork-near-dupes"],
        },
      ],
    });
    await signInAndOpen(page, `/curator?run=${ONLINE.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });

    const notes = page.getByTestId("curator-notes");
    await expect(
      notes.getByRole("heading", { name: "Reviewed by Claude Code" }),
    ).toBeVisible();
    const items = notes.getByTestId("curator-note");
    await expect(items).toHaveCount(2);
    /* Newest first, each with its verdict chip and a machine-readable time. */
    await expect(items.nth(0).getByTestId("curator-note-verdict")).toHaveText(
      "A miss",
    );
    await expect(items.nth(1).getByTestId("curator-note-verdict")).toHaveText(
      "Approved",
    );
    await expect(items.nth(0).locator("time")).toHaveAttribute(
      "datetime",
      iso(7_200),
    );
    await expect(items.nth(0)).toContainText(
      "Became a case: pulled-pork-near-dupes",
    );
    /* Text only: the tag shows as characters, the URL is no link, and the
     * line break is kept. */
    const text = items.nth(0).getByTestId("curator-note-text");
    await expect(text).toHaveText(
      "Close-to-yours missed a <b>near duplicate</b>: see https://example.com/x",
    );
    await expect(text.locator("b, a")).toHaveCount(0);
    const first = items.nth(1).getByTestId("curator-note-text");
    expect(await first.innerText()).toBe(
      "Approved both imports.\nThe oven one is the better pick.",
    );
    /* 66c: below the result cards and the work log (the folded
     * transcript is the log's now); the box to change it comes right
     * under the results ("Just ask"). */
    const order = await page.evaluate(() => {
      const position = (id: string) =>
        document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect()
          .top ?? -1;
      return {
        results: position("curator-results"),
        log: position("curator-worklog"),
        notes: position("curator-notes"),
        next: position("curator-next"),
      };
    });
    expect(order.next).toBeGreaterThan(order.results);
    expect(order.log).toBeGreaterThan(order.next);
    expect(order.notes).toBeGreaterThan(order.log);
    await axeClean(page);
  });

  test("a finished run: Add a note writes your own, shown at once, markup refused", async ({
    page,
  }) => {
    const stub = await stubRun(page, ONLINE);
    await signInAndOpen(page, `/curator?run=${ONLINE.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    await expectHydrated(
      page
        .getByTestId("curator-notes")
        .getByRole("button", { name: "Add a note" }),
    );

    const notes = page.getByTestId("curator-notes");
    await expect(notes.getByRole("heading", { name: "Notes" })).toBeVisible();
    await notes.getByRole("button", { name: "Add a note" }).click();
    const form = page.getByTestId("curator-note-form");
    await expect(form).toBeVisible();

    /* Markup is refused with the server's words, and nothing is sent. */
    await form.getByLabel("Your note", { exact: true }).fill("<b>bold</b>");
    await form.getByRole("button", { name: "Save note" }).click();
    await expect(page.getByTestId("curator-note-error")).toHaveText(
      "A note is plain text: no HTML tags.",
    );
    expect(stub.written).toEqual([]);

    /* A verdict and plain text post as you, and the note shows at once. */
    await form.getByLabel("A miss", { exact: true }).check();
    await form
      .getByLabel("Your note", { exact: true })
      .fill("It missed the near duplicate.");
    await form.getByRole("button", { name: "Save note" }).click();
    const note = notes.getByTestId("curator-note");
    await expect(note).toHaveCount(1);
    await expect(note).toBeFocused();
    await expect(note.getByTestId("curator-note-verdict")).toHaveText("A miss");
    await expect(note.getByTestId("curator-note-text")).toHaveText(
      "It missed the near duplicate.",
    );
    await expect(
      notes.getByRole("heading", { name: "Your note" }),
    ).toBeVisible();
    expect(stub.written).toEqual([
      { verdict: "miss", text: "It missed the near duplicate.", by: "you" },
    ]);
    await expect(
      notes.getByRole("button", { name: "Add a note" }),
    ).toBeVisible();
    await axeClean(page);

    /* The form open, with its error showing, is clean too. */
    await notes.getByRole("button", { name: "Add a note" }).click();
    await page
      .getByTestId("curator-note-form")
      .getByRole("button", { name: "Save note" })
      .click();
    await expect(page.getByTestId("curator-note-error")).toBeVisible();
    await axeClean(page);
  });

  test("online: a refused decision says why on its card and applies nothing", async ({
    page,
  }) => {
    const { posted, states, reviewReads } = await stubRun(page, ONLINE, {
      refuseOnce: ["call_plan_6"],
    });
    await signInAndOpen(page, `/curator?run=${ONLINE.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    const card = page.getByTestId("curator-online-card").nth(0);
    const importFirst = card.getByRole("button", {
      name: "Import Easy slow cooker BBQ pulled pork",
    });
    await expectHydrated(importFirst);
    await expect.poll(reviewReads).toBeGreaterThan(0);
    const readsBefore = reviewReads();
    await importFirst.click();
    await expect(card.getByRole("alert")).toHaveText(
      "call_plan_6 was already reviewed.",
    );
    /* Nothing applied: the card still waits, and the review is read again. */
    await expect(card).toHaveAttribute("data-state", "pending");
    expect(states.get("call_plan_6")).toBe("pending");
    await expect.poll(reviewReads).toBeGreaterThan(readsBefore);
    await expect(importFirst).toBeEnabled();
    await axeClean(page);
    /* A second try goes through. */
    await importFirst.click();
    await expect(card.getByTestId("curator-card-state")).toHaveText(
      "Imported. Open it",
    );
    await expect(card.getByRole("alert")).toHaveCount(0);
    expect(posted).toEqual([
      { decisions: [{ call: "call_plan_6", apply: true, queue: true }] },
      { decisions: [{ call: "call_plan_6", apply: true, queue: true }] },
    ]);
  });

  test("online: an import from a preferred source, approved by the curator, and one that failed and waits (53b)", async ({
    page,
  }) => {
    const commit = "3f2a9c1d7e5b4a6c8d0e2f4a6b8c0d2e4f6a8b0c";
    const tineats = "https://www.recipetineats.com/pulled-pork/";
    const serious = "https://www.seriouseats.com/easy-oven-pulled-pork-recipe";
    const base = ONLINE.outcome as {
      proposed: Record<string, unknown>[];
    } & Record<string, unknown>;
    const run: RunStub = {
      ...ONLINE,
      id: "01JD53B0PREFERRED000000001",
      outcome: {
        ...base,
        proposed: [
          { ...base.proposed[0], call: "call_plan_6" },
          { ...base.proposed[1], call: "call_plan_7" },
        ],
        auto: [
          {
            call: "call_plan_6",
            url: tineats,
            site: "recipetineats.com",
            state: "applied",
            slug: "easy-slow-cooker-bbq-pulled-pork",
            commit,
          },
          {
            call: "call_plan_7",
            url: serious,
            site: "seriouseats.com",
            state: "failed",
            slug: "easy-oven-pulled-pork",
            error: "import_failed: the page answered 500",
          },
        ],
      },
      lines: [
        ...ONLINE.lines,
        {
          step: "agent.autoapprove",
          data: {
            call: "call_plan_6",
            url: tineats,
            site: "recipetineats.com",
          },
        },
        {
          step: "agent.autoapprove",
          data: { call: "call_plan_7", url: serious, site: "seriouseats.com" },
          ok: false,
        },
      ],
    };
    const { posted } = await stubRun(page, run, {
      decided: {
        call_plan_6: {
          state: "applied",
          decidedAt: T0 + 31_000,
          auto: {
            by: "curator",
            rule: "preferred-source",
            site: "recipetineats.com",
          },
          commit,
        },
      },
    });
    await signInAndOpen(page, `/curator?run=${run.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });

    /* The plan says it imported from a preferred source itself. */
    await expect(page.getByTestId("curator-plan-step")).toHaveCount(8);
    await expect(page.locator('[data-step="auto"]')).toContainText(
      "Import from your preferred sources",
    );
    await expect(page.locator('[data-step="auto"]')).toContainText(
      "1 imported, 1 failed",
    );

    const results = page.getByTestId("curator-results");
    await expect(results).toContainText(
      "2 of 3 new · 1 approved by the curator · 1 held for your OK · 0 decided",
    );
    /* Still marked as the model's suggestion. */
    await expect(results.getByTestId("curator-suggested")).toHaveText(
      "suggested by qwen3.5:9b",
    );
    const cards = results.getByTestId("curator-online-card");
    await expect(cards).toHaveCount(2);

    /* The curator's own: marked, with its recipe, its commit and Undo. */
    const mine = cards.nth(0);
    await expect(mine).toHaveAttribute("data-approved-by", "curator");
    await expect(mine.getByTestId("curator-chip")).toHaveText(
      "Approved by the curator",
    );
    const state = mine.getByTestId("curator-card-state");
    await expect(state).toHaveText(
      "Imported — preferred source, approved by the curator. Open it · commit 3f2a9c1 · Undo in Git: revert commit 3f2a9c1",
    );
    await expect(state.getByRole("link", { name: "Open it" })).toHaveAttribute(
      "href",
      "/recipe/easy-slow-cooker-bbq-pulled-pork",
    );
    await expect(
      state.getByRole("link", { name: /^Undo in Git/ }),
    ).toHaveAttribute("href", "/git");
    await expect(mine.getByRole("button")).toHaveCount(0);

    /* The one that failed waits for you, saying why. */
    const waits = cards.nth(1);
    await expect(waits).toHaveAttribute("data-state", "pending");
    await expect(waits.getByTestId("curator-auto-failed")).toHaveText(
      "The curator tried to import it from seriouseats.com, a preferred source, and it failed: import_failed: the page answered 500. It waits for you.",
    );
    await axeClean(page);

    const importIt = waits.getByRole("button", {
      name: "Import Easy Oven Pulled Pork",
    });
    await expectHydrated(importIt);
    await importIt.click();
    await expect(waits.getByTestId("curator-card-state")).toHaveText(
      "Imported. Open it",
    );
    await expect(waits).not.toHaveAttribute("data-approved-by", "curator");
    expect(posted).toEqual([
      { decisions: [{ call: "call_plan_7", apply: true, queue: true }] },
    ]);
    await expect(results).toContainText(
      "2 of 3 new · 1 approved by the curator · 1 held for your OK · 1 decided",
    );
    await axeClean(page);
  });

  test("online: a pick held at <slug>-<site>, and a card that failed on a taken slug imported as another (53b)", async ({
    page,
  }) => {
    const base = ONLINE.outcome as {
      proposed: Record<string, unknown>[];
    } & Record<string, unknown>;
    const run: RunStub = {
      ...ONLINE,
      id: "01JD53B0TAKENSLUG000000001",
      held: [
        ONLINE.held[0],
        {
          ...ONLINE.held[1],
          input: {
            ...ONLINE.held[1].input,
            slug: "easy-oven-pulled-pork-seriouseats",
          },
          held: {
            ...ONLINE.held[1].held,
            slug: "easy-oven-pulled-pork-seriouseats",
          },
        },
      ],
      outcome: {
        ...base,
        proposed: [
          { ...base.proposed[0], call: "call_plan_6" },
          {
            ...base.proposed[1],
            call: "call_plan_7",
            slug: "easy-oven-pulled-pork-seriouseats",
            renamedFrom: "easy-oven-pulled-pork",
            takenBy: { name: "Easy Oven Pulled Pork", site: "example.com" },
          },
        ],
      },
    };
    const { posted } = await stubRun(page, run, {
      decided: {
        call_plan_6: {
          state: "failed",
          error:
            'slug_conflict: Content with slug "easy-slow-cooker-bbq-pulled-pork" already exists',
          retrySlug: "easy-slow-cooker-bbq-pulled-pork-recipetineats",
        },
      },
    });
    await signInAndOpen(page, `/curator?run=${run.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    const cards = page.getByTestId("curator-online-card");
    await expect(cards).toHaveCount(2);

    /* Held under its site's name, and said why. */
    await expect(cards.nth(1).getByTestId("curator-renamed")).toHaveText(
      "would be saved as “easy-oven-pulled-pork-seriouseats” (“easy-oven-pulled-pork” is taken by your Easy Oven Pulled Pork, from example.com)",
    );

    /* The failed card offers the other slug, through the review. */
    const failed = cards.nth(0);
    await expect(failed.getByTestId("curator-card-state")).toContainText(
      "it can be saved as “easy-slow-cooker-bbq-pulled-pork-recipetineats”",
    );
    const again = failed.getByRole("button", {
      name: /^Import as easy-slow-cooker-bbq-pulled-pork-recipetineats/,
    });
    await expectHydrated(again);
    await axeClean(page);
    await again.click();
    await expect(failed.getByTestId("curator-card-state")).toHaveText(
      "Imported as “easy-slow-cooker-bbq-pulled-pork-recipetineats”, as you chose: “easy-slow-cooker-bbq-pulled-pork” was taken. Open it",
    );
    await expect(failed.getByRole("link", { name: "Open it" })).toHaveAttribute(
      "href",
      "/recipe/easy-slow-cooker-bbq-pulled-pork-recipetineats",
    );
    expect(posted).toEqual([
      {
        decisions: [
          {
            call: "call_plan_6",
            apply: true,
            retry: true,
            slug: "easy-slow-cooker-bbq-pulled-pork-recipetineats",
            queue: true,
          },
        ],
      },
    ]);
    await axeClean(page);
  });

  test("online: a pick whose slug is taken is held under it, offering “Import as …”, the plain Import disabled (54a)", async ({
    page,
  }) => {
    const base = ONLINE.outcome as {
      proposed: Record<string, unknown>[];
    } & Record<string, unknown>;
    const offer = "easy-oven-pulled-pork-seriouseats";
    const run: RunStub = {
      ...ONLINE,
      id: "01JD54A0TAKENSLUG000000001",
      held: [ONLINE.held[0], ONLINE.held[1]],
      outcome: {
        ...base,
        proposed: [
          { ...base.proposed[0], call: "call_plan_6" },
          {
            ...base.proposed[1],
            call: "call_plan_7",
            takenBy: { name: "Easy Oven Pulled Pork", site: "example.com" },
            offerSlug: offer,
          },
        ],
      },
    };
    const { posted } = await stubRun(page, run, {
      decided: {
        /* Pending, as `curatorReview` answers a taken slug (no `state`:
         * the stub's own says pending). */
        call_plan_7: {
          offerSlug: offer,
          taken: {
            slug: "easy-oven-pulled-pork",
            name: "Easy Oven Pulled Pork",
            site: "example.com",
          },
        },
      },
    });
    await signInAndOpen(page, `/curator?run=${run.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    const cards = page.getByTestId("curator-online-card");
    await expect(cards).toHaveCount(2);
    const taken = cards.nth(1);

    /* Said, by which recipe, with the offer; the plain Import disabled. */
    await expect(taken.getByTestId("curator-taken")).toHaveText(
      `“easy-oven-pulled-pork” is taken by your Easy Oven Pulled Pork, from example.com: it can be imported as “${offer}”, or skipped.`,
    );
    await expect(
      taken.getByRole("button", { name: "Import Easy Oven Pulled Pork" }),
    ).toBeDisabled();
    await expect(
      taken.getByRole("button", { name: "Skip Easy Oven Pulled Pork" }),
    ).toBeEnabled();
    /* The other card is not taken: its own Import, no offer. */
    await expect(cards.nth(0).getByTestId("curator-taken")).toHaveCount(0);
    await expect(
      cards.nth(0).getByRole("button", {
        name: "Import Easy slow cooker BBQ pulled pork",
      }),
    ).toBeEnabled();
    const choose = taken.getByRole("button", {
      name: new RegExp(`^Import as ${offer}`),
    });
    await expectHydrated(choose);
    await axeClean(page);
    await choose.click();
    await expect(taken.getByTestId("curator-card-state")).toHaveText(
      `Imported as “${offer}”, as you chose: “easy-oven-pulled-pork” is your Easy Oven Pulled Pork, from example.com. Open it`,
    );
    await expect(taken.getByRole("link", { name: "Open it" })).toHaveAttribute(
      "href",
      `/recipe/${offer}`,
    );
    await expect(taken.getByTestId("curator-taken")).toHaveCount(0);
    expect(posted).toEqual([
      {
        decisions: [
          {
            call: "call_plan_7",
            apply: true,
            suffix: true,
            slug: offer,
            queue: true,
          },
        ],
      },
    ]);
    await axeClean(page);
  });

  /* 54a review (finding 1): an open-loop run's (or a follow-up's) held
   * import has no card — the review panel offers the other slug. */
  test("open loop: the review panel offers a taken slug's “Import as …”, unticked, and Save sends the choice (54a)", async ({
    page,
  }) => {
    const offer = "easy-oven-pulled-pork-seriouseats";
    const run: RunStub = {
      id: "01JD54A0PANELTAKEN00000001",
      prompt: "import these two pulled pork pages",
      intent: { id: "any", by: "rules", why: "an open ask" },
      held: [ONLINE.held[0], ONLINE.held[1]],
      answer: "Both imports are held for your OK.",
      lines: [{ step: "agent.start" }],
    };
    const { posted } = await stubRun(page, run, {
      decided: {
        call_plan_7: {
          offerSlug: offer,
          taken: {
            slug: "easy-oven-pulled-pork",
            name: "Easy Oven Pulled Pork",
            site: "example.com",
          },
        },
      },
    });
    await signInAndOpen(page, `/curator?run=${run.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    const panel = page.getByTestId("curator-review");
    await expect(panel.getByTestId("curator-review-call")).toHaveCount(2);
    await expect(panel.getByTestId("curator-review-taken")).toHaveText(
      `“easy-oven-pulled-pork” is taken by your Easy Oven Pulled Pork, from example.com: it can be imported as “${offer}”, or skipped. Skipped unless you tick “Import as ${offer}”.`,
    );
    const choice = panel.getByRole("checkbox", {
      name: `Import as ${offer}: Import a recipe from seriouseats.com`,
    });
    await expect(choice).not.toBeChecked();
    await expect(
      panel.getByRole("checkbox", {
        name: "Import a recipe from recipetineats.com",
      }),
    ).toBeChecked();
    await expect(panel.getByText("1 of 2 ticked")).toBeVisible();
    await expectHydrated(choice);
    await axeClean(page);
    await choice.click();
    await expect(choice).toBeChecked();
    await panel.getByRole("button", { name: "Save 2 changes" }).click();
    await expect(page.getByTestId("curator-review-status")).toHaveText(
      "Saved 2.",
    );
    expect(posted).toEqual([
      {
        decisions: [
          { call: "call_plan_6", apply: true },
          { call: "call_plan_7", apply: true, suffix: true, slug: offer },
        ],
      },
    ]);
    await expect(
      panel
        .locator('[data-testid="curator-review-call"][data-state="applied"]')
        .nth(1)
        .getByTestId("curator-review-state"),
    ).toHaveText(
      `Saved: imported as “${offer}”, as you chose: “easy-oven-pulled-pork” is your Easy Oven Pulled Pork, from example.com`,
    );
    await axeClean(page);
  });

  test("mine: Fits, Maybe and Close-but-no, each with Open and Add to shopping list", async ({
    page,
    request,
    createApiToken,
  }) => {
    const headers = { authorization: `Bearer ${await createApiToken()}` };
    const created = await request.post("/api/recipes", {
      headers,
      data: {
        name: "Curator London Fog",
        ingredients: ["1 cup milk", "1 bag Earl Grey tea"],
        instructions: ["Steep the tea.", "Froth the milk and pour it over."],
      },
    });
    expect(created.status()).toBe(201);
    const run: RunStub = {
      id: "01JD51D0M1NE00000000000001",
      prompt: "Recipes that work well in small batches with a milk frother",
      intent: {
        id: "mine",
        by: "rules",
        why: "it asks which of your recipes fit",
      },
      held: [],
      outcome: {
        kind: "mine",
        criterion: "A drink of hot or frothed milk, one or two servings.",
        searches: ["milk frother", "latte"],
        fit: ["curator-london-fog"],
        maybe: ["existing-recipe"],
        no: ["slow-cooker-cocoa"],
        unjudged: [],
        checked: 3,
        reasons: {
          "curator-london-fog": {
            name: "Curator London Fog",
            why: "1 drink. Its steps froth the milk.",
          },
          "existing-recipe": {
            name: "Existing Recipe",
            why: "It doesn't say how much it makes.",
          },
          "slow-cooker-cocoa": {
            name: "Slow Cooker Cocoa",
            why: "About 10 cups, so not a small batch.",
          },
        },
      },
      answer:
        "**Fits** (1 of the 3 I checked):\n\n- [Curator London Fog](/recipe/curator-london-fog) — 1 drink.",
      lines: [
        { step: "llm.intent", data: { task: "widen the search" } },
        { step: "recipe_search", data: { plan: true } },
        { step: "recipe_search", data: { plan: true } },
        { step: "llm.judge", data: { recipes: 3 } },
      ],
    };
    await stubRun(page, run);
    await signInAndOpen(page, `/curator?run=${run.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    const results = page.getByTestId("curator-results");
    await expect(results).toHaveAttribute("data-kind", "mine");
    await expect(results).toContainText("1 that fit · read 3");
    const cards = results.getByTestId("curator-mine-card");
    await expect(cards).toHaveCount(3);
    const fit = results.getByRole("list", { name: "Fits" });
    await expect(fit).toContainText("Curator London Fog");
    await expect(fit).toContainText("Fits");
    await expect(fit).toContainText("Its steps froth the milk.");
    await expect(results.getByRole("list", { name: "Maybe" })).toContainText(
      "Existing Recipe",
    );
    await expect(
      results.getByRole("list", { name: "Close, but no" }),
    ).toContainText("About 10 cups, so not a small batch.");
    await expect(
      fit.getByRole("link", { name: "Open Curator London Fog" }),
    ).toHaveAttribute("href", "/recipe/curator-london-fog");
    /* Nothing is held in a read: no review. */
    await expect(page.getByTestId("curator-review")).toHaveCount(0);
    await expect(page.locator('[data-step="judge"]')).toHaveAttribute(
      "data-state",
      "done",
    );
    await axeClean(page);

    /* Add to shopping list: onto the (only, main) list, said with a link. */
    const add = fit.getByRole("button", {
      name: "Add to shopping list: Curator London Fog",
    });
    await expectHydrated(add);
    await add.click();
    const said = fit.getByTestId("shopping-add-result");
    await expect(said).toContainText("2 items added to the shopping list.");
    await expect(
      said.getByRole("link", { name: "Open the list" }),
    ).toHaveAttribute("href", "/shopping");
  });

  test("plan: the held plan as one card, with its scales and heads-up, Approve through the review", async ({
    page,
  }) => {
    const create = {
      id: "call_plan_3",
      tool: "group_create",
      phrase: "Make the meal plan “Thanksgiving 2027”",
      input: {
        group: {
          name: "Thanksgiving 2027",
          slug: "thanksgiving-2027",
          kind: "meal-plan",
          tags: ["thanksgiving"],
          date: "2027-11-25",
          items: [
            { recipe: "green-beans", label: "Side" },
            {
              recipe: "cranberry-curd-tart",
              label: "Dessert",
              scale: "1/4",
              note: "2 servings",
            },
          ],
        },
      },
      held: {},
    };
    const run: RunStub = {
      id: "01JD51D0PLAN0000000000001",
      prompt:
        "Plan Thanksgiving from its menu; we bring 2 servings of the cranberry curd tart plus a simple side",
      intent: { id: "plan", by: "rules", why: "it sounds like a plan" },
      held: [create],
      outcome: {
        kind: "plan",
        holiday: "thanksgiving",
        name: "Thanksgiving 2027",
        slug: "thanksgiving-2027",
        tags: ["thanksgiving"],
        date: "2027-11-25",
        items: [
          {
            slug: "green-beans",
            label: "Side",
            name: "Green Beans",
            how: "picked",
            why: "A simple side for the meal.",
            servings: 2,
            yieldText: "1 9x13-inch pan",
          },
          {
            slug: "cranberry-curd-tart",
            label: "Dessert",
            scale: "1/4",
            name: "Cranberry Curd Tart",
            how: "named",
            servings: 2,
            yields: 8,
          },
        ],
        unresolved: [],
        ambiguous: [],
        empty: [],
        proposed: true,
      },
      answer: [
        "A meal plan, held for your OK: **Thanksgiving 2027** (tagged thanksgiving).",
        "",
        "- Side: [Green Beans](/recipe/green-beans)",
        "- Dessert: [Cranberry Curd Tart](/recipe/cranberry-curd-tart) ×1/4 (2 servings; it makes 8)",
        "",
        "**Heads up:** I couldn't find “the stuffing” in your recipes.",
      ].join("\n"),
      lines: [
        { step: "llm.intent", data: { task: "read the ask" } },
        { step: "holiday_get", data: { plan: true } },
        { step: "llm.judge", data: { recipes: 4 } },
        { step: "group_create", data: { plan: true } },
      ],
    };
    const { posted } = await stubRun(page, run);
    await signInAndOpen(page, `/curator?run=${run.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    const card = page.getByTestId("curator-plan-card");
    await expect(card).toContainText("Thanksgiving 2027");
    await expect(card).toContainText(
      "Tagged thanksgiving · for Thursday, November 25, 2027",
    );
    const items = card.getByTestId("curator-plan-item");
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText("Side");
    await expect(items.nth(0)).toContainText(
      "2 servings · its yield, “1 9x13-inch pan”, isn't in servings: not scaled",
    );
    await expect(items.nth(1).getByTestId("curator-plan-scale")).toHaveText(
      "×1/4",
    );
    await expect(items.nth(1)).toContainText(
      "named in your ask · 2 servings · it makes 8",
    );
    await expect(
      items.nth(1).getByRole("link", { name: "Cranberry Curd Tart" }),
    ).toHaveAttribute("href", "/recipe/cranberry-curd-tart");
    await expect(card.getByTestId("curator-heads-up")).toContainText(
      "I couldn't find “the stuffing” in your recipes.",
    );
    await expect(
      page.getByTestId("curator-plan-result").getByTestId("curator-suggested"),
    ).toBeVisible();
    await expect(page.getByTestId("curator-review")).toHaveCount(0);
    await expect(page.locator('[data-step="find"]')).toHaveAttribute(
      "data-state",
      "skipped",
    );
    await axeClean(page);

    const approve = card.getByRole("button", {
      name: "Approve Thanksgiving 2027",
    });
    await expectHydrated(approve);
    await approve.click();
    /* 57c: Approve names the plan first: the field, pre-filled and
     * focused; Enter saves it under the suggestion. */
    const field = card.getByLabel("Name the new plan", { exact: true });
    await expect(field).toHaveValue("Thanksgiving 2027");
    await expect(field).toBeFocused();
    await axeClean(page);
    await field.press("Enter");
    const state = card.getByTestId("curator-card-state");
    await expect(state).toHaveText("Saved. Open the plan");
    await expect(state).toBeFocused();
    await expect(
      state.getByRole("link", { name: "Open the plan" }),
    ).toHaveAttribute("href", "/group/thanksgiving-2027");
    expect(posted).toEqual([
      {
        decisions: [
          { call: "call_plan_3", apply: true, name: "Thanksgiving 2027" },
        ],
      },
    ]);
    /* Decided, and what comes next: its ingredients on the list. */
    await expect(card.getByRole("button")).toHaveCount(1);
    await expect(
      card.getByRole("button", { name: "Put it on my shopping list" }),
    ).toBeVisible();
  });

  test("57c: Approve opens a name field pre-filled with the suggestion; Cancel and Escape give focus back; a new name is saved", async ({
    page,
  }) => {
    const create = {
      id: "call_plan_name",
      tool: "group_create",
      phrase: "Make the plan “Sunday Supper”",
      input: {
        group: {
          name: "Sunday Supper",
          slug: "sunday-supper",
          kind: "meal-plan",
          items: [{ recipe: "green-beans", label: "Side" }],
        },
      },
      held: {},
    };
    const run: RunStub = {
      id: "01JD57C0PLANNAME000000001",
      prompt: "plan Sunday supper with the green beans",
      intent: { id: "plan", by: "rules", why: "it sounds like a plan" },
      held: [create],
      outcome: {
        kind: "plan",
        name: "Sunday Supper",
        slug: "sunday-supper",
        tags: [],
        items: [
          {
            slug: "green-beans",
            label: "Side",
            name: "Green Beans",
            how: "named",
          },
        ],
        unresolved: [],
        ambiguous: [],
        empty: [],
        proposed: true,
      },
      answer:
        "A meal plan, held for your OK: **Sunday Supper**.\n\n- Side: [Green Beans](/recipe/green-beans)",
      lines: [
        { step: "llm.intent", data: { task: "read the ask" } },
        { step: "group_create", data: { plan: true } },
      ],
    };
    const { posted } = await stubRun(page, run);
    await signInAndOpen(page, `/curator?run=${run.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    const card = page.getByTestId("curator-plan-card");
    const approve = card.getByRole("button", {
      name: "Approve Sunday Supper",
      exact: true,
    });
    await expectHydrated(approve);

    /* Open: the field, labelled, pre-filled, focused with its text selected. */
    await approve.click();
    const field = card.getByLabel("Name the new plan", { exact: true });
    await expect(field).toHaveValue("Sunday Supper");
    await expect(field).toBeFocused();
    expect(
      await field.evaluate(
        (input: HTMLInputElement) =>
          input.selectionEnd! - input.selectionStart!,
      ),
    ).toBe("Sunday Supper".length);
    await expect(approve).toHaveCount(0);

    /* Cancel: closed, nothing posted, focus back on Approve. */
    await field.fill("Not this one");
    await card.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(field).toHaveCount(0);
    await expect(approve).toBeFocused();
    /* Escape: the same, and it opens pre-filled again. */
    await approve.click();
    await expect(field).toHaveValue("Sunday Supper");
    await field.press("Escape");
    await expect(field).toHaveCount(0);
    await expect(approve).toBeFocused();
    expect(posted).toEqual([]);

    /* A new name, saved: posted with the decision, the card says it. */
    await approve.click();
    await field.fill("  Lazy Sunday Supper  ");
    await card.getByRole("button", { name: "Save", exact: true }).click();
    const state = card.getByTestId("curator-card-state");
    await expect(state).toHaveText(
      "Saved as “Lazy Sunday Supper”. Open the plan",
    );
    await expect(state).toBeFocused();
    await expect(
      state.getByRole("link", { name: "Open the plan" }),
    ).toHaveAttribute("href", "/group/lazy-sunday-supper");
    await expect(card.getByTestId("curator-plan-title")).toHaveText(
      "Lazy Sunday Supper",
    );
    expect(posted).toEqual([
      {
        decisions: [
          {
            call: "call_plan_name",
            apply: true,
            name: "  Lazy Sunday Supper  ",
          },
        ],
      },
    ]);
    /* Decided, and what comes next: its ingredients on the list. */
    await expect(card.getByRole("button")).toHaveCount(1);
    await expect(
      card.getByRole("button", { name: "Put it on my shopping list" }),
    ).toBeVisible();
  });

  test("54c: the pantry's changes as cards, Save and Skip through the review", async ({
    page,
  }) => {
    const tick = {
      id: "call_plan_2",
      tool: "shopping_check",
      phrase: "Tick the shopping list",
      input: { names: ["eggs"] },
      held: {},
    };
    const add = {
      id: "call_plan_4",
      tool: "inventory_add",
      phrase: "Add to what's on hand",
      input: { items: ["Campari"] },
      held: {},
    };
    const run: RunStub = {
      id: "01JD54C0PANTRY00000000001",
      prompt: "I bought eggs and a bottle of Campari",
      intent: { id: "pantry", by: "rules", why: "it's about what's on hand" },
      held: [tick, add],
      outcome: {
        kind: "pantry",
        changes: [
          {
            call: "call_plan_2",
            tool: "shopping_check",
            words: "Tick eggs on the shopping list",
            items: ["3 large eggs", "1 egg (room temperature)"],
            href: "/shopping",
            hrefWords: "Open the shopping list",
            proposed: true,
          },
          {
            call: "call_plan_4",
            tool: "inventory_add",
            words: "Add Campari to what's on hand",
            items: ["Campari"],
            href: "/make",
            hrefWords: "Open What can I make?",
            proposed: true,
          },
        ],
        notes: ["Gnista is already on hand."],
      },
      answer: [
        "Held for your OK:",
        "- Tick eggs on the shopping list.",
        "- Add Campari to what's on hand.",
        "",
        "**Heads up:** Gnista is already on hand.",
      ].join("\n"),
      lines: [
        { step: "llm.intent", data: { task: "read the ask" } },
        { step: "inventory_get", data: { plan: true } },
        { step: "shopping_check", data: { plan: true } },
        { step: "inventory_add", data: { plan: true } },
      ],
    };
    const { posted } = await stubRun(page, run);
    await signInAndOpen(page, `/curator?run=${run.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });

    /* The run's intent, named in the site's words. */
    await expect(page.getByTestId("curator-tile-kind")).toHaveText(
      "What I have",
    );
    const changes = page.getByTestId("curator-changes");
    await expect(changes).toHaveAttribute("data-kind", "pantry");
    await expect(changes).toContainText("What's on hand, held for your OK");
    await expect(changes.getByTestId("curator-suggested")).toBeVisible();
    const cards = page.getByTestId("curator-change-card");
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText("Tick eggs on the shopping list");
    await expect(
      cards.nth(0).getByTestId("curator-change-items"),
    ).toContainText("3 large eggs");
    await expect(cards.nth(1)).toContainText("Add Campari to what's on hand");
    await expect(page.getByTestId("curator-heads-up")).toContainText(
      "Gnista is already on hand.",
    );
    /* The cards hold the run's two calls: the review panel has none left. */
    await expect(page.getByTestId("curator-review")).toHaveCount(0);
    await axeClean(page);

    const save = cards.nth(0).getByRole("button", {
      name: "Save Tick eggs on the shopping list",
    });
    await expectHydrated(save);
    await save.click();
    const state = cards.nth(0).getByTestId("curator-card-state");
    await expect(state).toHaveText("Saved. Open the shopping list");
    await expect(state).toBeFocused();
    await expect(
      state.getByRole("link", { name: "Open the shopping list" }),
    ).toHaveAttribute("href", "/shopping");

    await cards
      .nth(1)
      .getByRole("button", { name: "Skip Add Campari to what's on hand" })
      .click();
    await expect(cards.nth(1).getByTestId("curator-card-state")).toHaveText(
      "Skipped by you — nothing written.",
    );
    expect(posted).toEqual([
      { decisions: [{ call: "call_plan_2", apply: true }] },
      { decisions: [{ call: "call_plan_4", apply: false }] },
    ]);
    await expect(cards.getByRole("button")).toHaveCount(0);
  });

  /* 56a (Roger's 55 c04): several dishes off a plan hold one removal each,
   * shown as one list — each row its own Save and Skip, and "Save all" for
   * the rows still pending, in one review. */
  test("56a: several removals as one list: save one, skip one, then Save all for the rest", async ({
    page,
  }) => {
    const dishes = [
      ["call_plan_3", "roast-turkey", "Roast Turkey"],
      ["call_plan_4", "cornbread-stuffing", "Cornbread Stuffing"],
      ["call_plan_5", "dinner-rolls", "Dinner Rolls"],
      ["call_plan_6", "turkey-gravy", "Turkey Gravy"],
    ] as const;
    const words = (name: string) =>
      `Take ${name} off the plan “Thanksgiving Dinner”`;
    const run: RunStub = {
      id: "01JD56A0REMOVE00000000001",
      prompt:
        "take the turkey, the stuffing, the rolls, the gravy and the pie off the Thanksgiving Dinner plan",
      intent: { id: "plan", by: "rules", why: "it sounds like a plan" },
      held: dishes.map(([id, recipe, name]) => ({
        id,
        tool: "group_remove_item",
        phrase: words(name),
        input: { group: "thanksgiving-dinner", recipe },
        held: {},
      })),
      outcome: {
        kind: "plan",
        target: {
          type: "group",
          slug: "thanksgiving-dinner",
          name: "Thanksgiving Dinner",
        },
        changes: dishes.map(([call, , name]) => ({
          call,
          tool: "group_remove_item",
          words: words(name),
          items: [name],
          href: "/group/thanksgiving-dinner",
          hrefWords: "Open the plan",
          proposed: true,
        })),
        notes: [
          "[Thanksgiving Dinner](/group/thanksgiving-dinner) has no “pie”, so there was nothing to take off for it. It has: Roast Turkey, Cornbread Stuffing, Dinner Rolls, Turkey Gravy.",
        ],
      },
      answer: [
        "Held for your OK:",
        ...dishes.map(([, , name]) => `- ${words(name)}.`),
        "",
        "**Heads up:** [Thanksgiving Dinner](/group/thanksgiving-dinner) has no “pie”, so there was nothing to take off for it. It has: Roast Turkey, Cornbread Stuffing, Dinner Rolls, Turkey Gravy.",
      ].join("\n"),
      lines: [
        { step: "group_get", data: { id: "call_plan_2", plan: true } },
        ...dishes.map(([id]) => ({
          step: "group_remove_item",
          data: { id, plan: true },
        })),
      ],
    };
    const { posted } = await stubRun(page, run);
    await signInAndOpen(page, `/curator?run=${run.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });

    const changes = page.getByTestId("curator-changes");
    await expect(changes).toHaveAttribute("data-kind", "plan");
    await expect(changes).toContainText("The meal plan, held for your OK");
    const cards = page.getByTestId("curator-change-card");
    await expect(cards).toHaveCount(4);
    for (const [index, [, , name]] of dishes.entries()) {
      await expect(cards.nth(index)).toContainText(words(name));
    }
    await expect(page.getByTestId("curator-heads-up")).toContainText(
      "has no “pie”",
    );
    /* The cards hold the run's four calls: the review panel has none. */
    await expect(page.getByTestId("curator-review")).toHaveCount(0);
    const saveAll = page.getByRole("button", { name: "Save all", exact: true });
    await expect(saveAll).toBeVisible();
    await expect(page.getByTestId("curator-save-all")).toContainText(
      "Saves the 4 changes still held.",
    );
    await axeClean(page);

    /* One row saved: that row says so and takes focus. */
    const save = cards.nth(0).getByRole("button", {
      name: `Save ${words("Roast Turkey")}`,
      exact: true,
    });
    await expectHydrated(save);
    await save.click();
    const first = cards.nth(0).getByTestId("curator-card-state");
    await expect(first).toHaveText("Saved. Open the plan");
    await expect(first).toBeFocused();
    await expect(page.getByTestId("curator-save-all")).toContainText(
      "Saves the 3 changes still held.",
    );

    /* One row skipped. */
    await cards
      .nth(1)
      .getByRole("button", {
        name: `Skip ${words("Cornbread Stuffing")}`,
        exact: true,
      })
      .click();
    await expect(cards.nth(1).getByTestId("curator-card-state")).toHaveText(
      "Skipped by you — nothing written.",
    );

    /* Save all: only the two rows still pending, in one review. */
    await saveAll.click();
    const said = page.getByTestId("curator-save-all-status");
    await expect(said).toHaveText("Saved 2.");
    await expect(said).toBeFocused();
    for (const index of [2, 3]) {
      await expect(
        cards.nth(index).getByTestId("curator-card-state"),
      ).toHaveText("Saved. Open the plan");
    }
    expect(posted).toEqual([
      { decisions: [{ call: "call_plan_3", apply: true }] },
      { decisions: [{ call: "call_plan_4", apply: false }] },
      {
        decisions: [
          { call: "call_plan_5", apply: true },
          { call: "call_plan_6", apply: true },
        ],
      },
    ]);
    /* Nothing pending: Save all is gone, and every row's buttons too. */
    await expect(saveAll).toHaveCount(0);
    await expect(changes.getByRole("button")).toHaveCount(0);
  });

  test("56b: a compound ask as two part cards: Save all in part 1, Skip part 2, and part 2 writes nothing", async ({
    page,
  }) => {
    const removals = [
      ["call_plan_3", "roast-turkey", "Roast Turkey"],
      ["call_plan_4", "turkey-gravy", "Turkey Gravy"],
    ] as const;
    const words = (name: string) =>
      `Take ${name} off the plan “Thanksgiving Dinner”`;
    const planItems = [
      ["glazed-ham", "Main", "Glazed Ham"],
      ["green-beans", "Side", "Green Beans"],
      ["pumpkin-pie", "Dessert", "Pumpkin Pie"],
    ] as const;
    const create = {
      id: "call_plan_8",
      tool: "group_create",
      phrase: "Make the meal plan “Thanksgiving 2026”",
      input: {
        group: {
          name: "Thanksgiving 2026",
          slug: "thanksgiving-2026",
          kind: "meal-plan",
          tags: ["thanksgiving"],
          date: "2026-11-26",
          items: planItems.map(([recipe, label]) => ({
            recipe,
            label,
            note: "8 servings",
          })),
        },
      },
      held: {},
    };
    const part1 = [
      "Held for your OK:",
      ...removals.map(([, , name]) => `- ${words(name)}.`),
    ].join("\n");
    const part2 = [
      "A meal plan, held for your OK: **Thanksgiving 2026** (tagged thanksgiving).",
      "",
      ...planItems.map(
        ([slug, label, name]) =>
          `- ${label}: [${name}](/recipe/${slug}) (8 servings; its yield doesn't say how many)`,
      ),
    ].join("\n");
    const carried = [
      "for Thanksgiving, from part 1",
      "leaving out Roast Turkey and Turkey Gravy, which part 1 takes off",
    ];
    const run: RunStub = {
      id: "01JD56B0COMPOUND000000001",
      prompt:
        "take the turkey and the gravy off the Thanksgiving Dinner plan and give me a plan for 8",
      intent: { id: "plan", by: "rules", why: "it sounds like a plan" },
      held: [
        ...removals.map(([id, recipe, name]) => ({
          id,
          tool: "group_remove_item",
          phrase: words(name),
          input: { group: "thanksgiving-dinner", recipe },
          held: {},
        })),
        create,
      ],
      outcome: {
        kind: "parts",
        parts: [
          {
            ask: "take the turkey and the gravy off the Thanksgiving Dinner plan",
            intent: "plan",
            text: part1,
            calls: ["call_plan_2", "call_plan_3", "call_plan_4"],
            outcome: {
              kind: "plan",
              target: {
                type: "group",
                slug: "thanksgiving-dinner",
                name: "Thanksgiving Dinner",
              },
              changes: removals.map(([call, , name]) => ({
                call,
                tool: "group_remove_item",
                words: words(name),
                items: [name],
                href: "/group/thanksgiving-dinner",
                hrefWords: "Open the plan",
                proposed: true,
              })),
              notes: [],
            },
          },
          {
            ask: "give me a plan for 8",
            intent: "plan",
            carried,
            text: part2,
            calls: ["call_plan_5", "call_plan_6", "call_plan_7", "call_plan_8"],
            outcome: {
              kind: "plan",
              holiday: "thanksgiving",
              name: "Thanksgiving 2026",
              slug: "thanksgiving-2026",
              tags: ["thanksgiving"],
              date: "2026-11-26",
              items: planItems.map(([slug, label, name]) => ({
                slug,
                label,
                name,
                how: label === "Side" ? "picked" : "first",
                servings: 8,
              })),
              unresolved: [],
              ambiguous: [],
              empty: [],
              proposed: true,
            },
          },
        ],
      },
      answer: [
        "I read two things in your ask. Each is held on its own, to save or skip by itself:",
        "",
        "1. take the turkey and the gravy off the Thanksgiving Dinner plan",
        `2. give me a plan for 8 (${carried.join("; ")})`,
        "",
        "**1. Take the turkey and the gravy off the Thanksgiving Dinner plan**",
        "",
        part1,
        "",
        "**2. Give me a plan for 8**",
        "",
        part2,
      ].join("\n"),
      lines: [
        { step: "intent.split", data: { parts: 2, intents: ["plan", "plan"] } },
        { step: "group_get", data: { id: "call_plan_2", plan: true } },
        ...removals.map(([id]) => ({
          step: "group_remove_item",
          data: { id, plan: true },
        })),
        { step: "llm.intent", data: { task: "read the ask" } },
        { step: "holiday_get", data: { plan: true } },
        { step: "llm.judge", data: { recipes: 2 } },
        { step: "group_create", data: { plan: true } },
      ],
    };
    const { posted } = await stubRun(page, run);
    await signInAndOpen(page, `/curator?run=${run.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });

    await expect(page.getByTestId("curator-results")).toHaveAttribute(
      "data-kind",
      "parts",
    );
    const parts = page.getByTestId("curator-part");
    await expect(parts).toHaveCount(2);
    const [first, second] = [parts.nth(0), parts.nth(1)];
    await expect(
      first.getByRole("heading", {
        name: "Part 1 · Plan meals Take the turkey and the gravy off the Thanksgiving Dinner plan",
      }),
    ).toBeVisible();
    await expect(
      second.getByRole("heading", {
        name: "Part 2 · Plan meals Give me a plan for 8",
      }),
    ).toBeVisible();
    await expect(second.getByTestId("curator-part-carried")).toHaveText(
      `From earlier in your ask: ${carried.join("; ")}.`,
    );
    /* Part 1: 56a's list, its Save all only its own. */
    const cards = first.getByTestId("curator-change-card");
    await expect(cards).toHaveCount(2);
    const saveAll = first.getByRole("button", {
      name: "Save all in this part",
      exact: true,
    });
    await expect(first.getByTestId("curator-save-all")).toContainText(
      "Saves the 2 changes still held in this part.",
    );
    /* Part 2: the plan's own card, its heading under the part's (h4). */
    await expect(
      second.getByRole("heading", {
        level: 4,
        name: "A meal plan, held for your OK",
      }),
    ).toBeVisible();
    const planCard = second.getByTestId("curator-plan-card");
    await expect(planCard.getByTestId("curator-plan-item")).toHaveCount(3);
    await expect(planCard).not.toContainText("Turkey");
    /* The cards hold the run's three calls: the review panel has none. */
    await expect(page.getByTestId("curator-review")).toHaveCount(0);
    await expect(page.locator('[data-step="split"]')).toHaveAttribute(
      "data-state",
      "done",
    );
    await axeClean(page);

    /* Save part 1: both its removals, in one review, and nothing of part 2. */
    await expectHydrated(saveAll);
    await saveAll.click();
    const said = first.getByTestId("curator-save-all-status");
    await expect(said).toHaveText("Saved 2.");
    await expect(said).toBeFocused();
    for (const index of [0, 1]) {
      await expect(
        cards.nth(index).getByTestId("curator-card-state"),
      ).toHaveText("Saved. Open the plan");
    }
    await expect(planCard).toHaveAttribute("data-state", "pending");
    await expect(
      planCard.getByRole("button", { name: "Approve Thanksgiving 2026" }),
    ).toBeEnabled();

    /* Skip part 2: the new plan is never made. */
    await planCard
      .getByRole("button", { name: "Skip Thanksgiving 2026", exact: true })
      .click();
    await expect(planCard.getByTestId("curator-card-state")).toHaveText(
      "Skipped by you — nothing written.",
    );
    expect(posted).toEqual([
      {
        decisions: [
          { call: "call_plan_3", apply: true },
          { call: "call_plan_4", apply: true },
        ],
      },
      { decisions: [{ call: "call_plan_8", apply: false }] },
    ]);
    await expect(
      page.getByTestId("curator-results").getByRole("button"),
    ).toHaveCount(0);
  });

  /* 57a (Roger's 56 b01): one ask per line. The box says so beside
   * Ctrl+Enter; the row counts the lines as asks (the server's own line
   * rule, `lines.ts`), and the run shows one part card per line. */
  test("57a: one ask per line — the hint, “3 asks” on the run, and a part card per line", async ({
    page,
  }) => {
    const remove = {
      id: "call_plan_2",
      tool: "group_remove_item",
      phrase: "Take Roast Turkey off the plan “Thanksgiving”",
      input: { group: "thanksgiving", recipe: "roast-turkey" },
      held: {},
    };
    const add = {
      id: "call_plan_4",
      tool: "shopping_add",
      phrase: "Put a recipe on the shopping list",
      input: { recipe: "pernil" },
      held: {},
    };
    const tick = {
      id: "call_plan_6",
      tool: "shopping_check",
      phrase: "Tick the shopping list",
      input: { names: ["eggs"] },
      held: {},
    };
    const lines = [
      "take the turkey off the Thanksgiving plan",
      "put the pernil on the shopping list",
      "I bought eggs",
    ];
    const answers = [
      "Held for your OK:\n- Take Roast Turkey (you said “turkey”) off the plan “Thanksgiving”.",
      "Held for your OK:\n- Put Pernil on the shopping list.",
      "Held for your OK:\n- Tick eggs on the shopping list.",
    ];
    const change = (
      call: string,
      tool: string,
      words: string,
      items: string[],
      href: string,
      hrefWords: string,
    ) => ({ call, tool, words, items, href, hrefWords, proposed: true });
    const run: RunStub = {
      id: "01JD57A0L1NES000000000001",
      prompt: lines.join("\n"),
      intent: {
        id: "plan",
        by: "rules",
        why: "3 asks, one per line",
        asks: 3,
      },
      held: [remove, add, tick],
      outcome: {
        kind: "parts",
        parts: [
          {
            ask: lines[0],
            intent: "plan",
            text: answers[0],
            calls: ["call_plan_1", "call_plan_2"],
            outcome: {
              kind: "plan",
              target: {
                type: "group",
                slug: "thanksgiving",
                name: "Thanksgiving",
              },
              changes: [
                change(
                  "call_plan_2",
                  "group_remove_item",
                  "Take Roast Turkey (you said “turkey”) off the plan “Thanksgiving”",
                  ["Roast Turkey"],
                  "/group/thanksgiving",
                  "Open the plan",
                ),
              ],
              notes: [],
            },
          },
          {
            ask: lines[1],
            intent: "shopping",
            text: answers[1],
            calls: ["call_plan_3", "call_plan_4"],
            outcome: {
              kind: "shopping",
              changes: [
                change(
                  "call_plan_4",
                  "shopping_add",
                  "Put Pernil on the shopping list",
                  ["Pernil (Puerto Rican Roast Pork)"],
                  "/shopping",
                  "Open the shopping list",
                ),
              ],
              notes: [],
            },
          },
          {
            ask: lines[2],
            intent: "pantry",
            text: answers[2],
            calls: ["call_plan_5", "call_plan_6"],
            outcome: {
              kind: "pantry",
              changes: [
                change(
                  "call_plan_6",
                  "shopping_check",
                  "Tick eggs on the shopping list",
                  ["3 large eggs"],
                  "/shopping",
                  "Open the shopping list",
                ),
              ],
              notes: [],
            },
          },
        ],
      },
      answer: [
        "I read three things in your ask. Each is held on its own, to save or skip by itself:",
        "",
        ...lines.map((line, index) => `${index + 1}. ${line}`),
        ...lines.flatMap((line, index) => [
          "",
          `**${index + 1}. ${line.charAt(0).toUpperCase()}${line.slice(1)}**`,
          "",
          answers[index],
        ]),
      ].join("\n"),
      lines: [
        {
          step: "intent.split",
          data: { parts: 3, intents: ["plan", "shopping", "pantry"] },
        },
        { step: "group_get", data: { id: "call_plan_1", plan: true } },
        { step: "group_remove_item", data: { id: "call_plan_2", plan: true } },
        { step: "llm.intent", data: { task: "read the ask" } },
        { step: "shopping_add", data: { id: "call_plan_4", plan: true } },
        { step: "llm.intent", data: { task: "read the ask" } },
        { step: "shopping_check", data: { id: "call_plan_6", plan: true } },
      ],
    };
    const { posted } = await stubRun(page, run);
    /* The start is the stub's: the page posts the lines as one ask. */
    const sent: unknown[] = [];
    await page.route(
      (url) => url.pathname === "/api/agent",
      async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        sent.push(route.request().postDataJSON());
        await route.fulfill({
          status: 202,
          json: { job: run.id, intent: run.intent },
        });
      },
    );
    await signInAndOpen(page);

    /* The hint beside Ctrl+Enter, read with the box. */
    const box = askBox(page);
    await expectHydrated(box);
    await expect(page.getByTestId("curator-ask-form")).toContainText(
      "One ask per line to do several at once.",
    );
    await expect(box).toHaveAccessibleDescription(
      /\+Enter sends\. One ask per line to do several at once\./,
    );

    await box.fill(lines.join("\n"));
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/curator\\?run=${run.id}$`), {
      timeout: FIRST_VISIT,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      prompt: lines.join("\n"),
      intent: "auto",
      hold: true,
    });
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });

    /* The run: three asks, no one intent pressed, and no one plan's steps
     * (Da13). */
    await expect(page.getByTestId("curator-tile-kind")).toHaveText("3 asks");
    await openKind(page);
    await expect(page.getByTestId("curator-run-intents-why")).toContainText(
      "3 asks, one per line, each read by its own words.",
    );
    await expect(
      page.getByTestId("curator-run").getByTestId("curator-plan"),
    ).toHaveCount(0);
    await expect(
      runIntents(page).getByRole("button", { pressed: true }),
    ).toHaveCount(0);

    /* One part card per line, each its own change, saved by itself. */
    await expect(page.getByTestId("curator-results")).toHaveAttribute(
      "data-kind",
      "parts",
    );
    const parts = page.getByTestId("curator-part");
    await expect(parts).toHaveCount(3);
    await expect(
      parts.nth(1).getByRole("heading", {
        name: "Part 2 · Shopping list Put the pernil on the shopping list",
      }),
    ).toBeVisible();
    await expect(
      parts.nth(2).getByRole("heading", {
        name: "Part 3 · What's on hand I bought eggs",
      }),
    ).toBeVisible();
    for (const index of [0, 1, 2]) {
      await expect(
        parts.nth(index).getByTestId("curator-change-card"),
      ).toHaveCount(1);
    }
    await expect(page.getByTestId("curator-review")).toHaveCount(0);
    await axeClean(page);

    const save = parts
      .nth(1)
      .getByRole("button", { name: "Save Put Pernil on the shopping list" });
    await expectHydrated(save);
    await save.click();
    await expect(parts.nth(1).getByTestId("curator-card-state")).toHaveText(
      "Saved. Open the shopping list",
    );
    expect(posted).toEqual([
      { decisions: [{ call: "call_plan_4", apply: true }] },
    ]);
    /* The other lines' changes are still held. */
    for (const index of [0, 2]) {
      await expect(
        parts.nth(index).getByRole("button", { name: /^Save / }),
      ).toBeEnabled();
    }
  });

  /* 57a review 2 (Da13): a lines run that held nothing keeps its note as
   * the card — whatever its first line's intent — and shows no one plan's
   * steps. */
  test("57a: a line it couldn't read — the note on the card, no plan's steps", async ({
    page,
  }) => {
    const note =
      "I read 2 asks; line 2 (“that use a slow cooker”) goes on from the line before, so I changed nothing: put one whole ask on each line.";
    const run: RunStub = {
      id: "01JD57A0L1NES000000000002",
      prompt: "put the pernil on the shopping list\nthat use a slow cooker",
      intent: {
        id: "shopping",
        by: "rules",
        why: "2 asks, one per line",
        asks: 2,
      },
      held: [],
      outcome: { kind: "plan", changes: [], notes: [note], lines: 2 },
      answer: note,
      lines: [],
    };
    await stubRun(page, run);
    await signInAndOpen(page, `/curator?run=${run.id}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    await openKind(page);
    await expect(page.getByTestId("curator-run-intents-why")).toContainText(
      "2 asks, one per line, each read by its own words.",
    );
    const results = page.getByTestId("curator-results");
    await expect(results).toHaveAttribute("data-kind", "plan");
    await expect(results.getByTestId("curator-lines-note")).toHaveText(note);
    await expect(results).toContainText("Nothing changed");
    await expect(results).not.toContainText("Nothing to change");
    await expect(
      page.getByTestId("curator-run").getByTestId("curator-plan"),
    ).toHaveCount(0);
    await expect(page.getByTestId("curator-review")).toHaveCount(0);
    await axeClean(page);
  });

  test("a live plan: its steps move as the job logs them, said in the one status line", async ({
    page,
  }) => {
    /* Reads 1–5 (a second apart): reading pages, the last open; then ended. */
    await stubRun(page, ONLINE, {
      progress: (read) =>
        read <= 5
          ? { lines: 6, open: true, ended: false }
          : { lines: ONLINE.lines.length, open: false, ended: true },
    });
    await signInAndOpen(page, `/curator?run=${ONLINE.id}`);
    await expect(status(page)).toHaveText("Working: read the best pages…", {
      timeout: RUN,
    });
    const pages = page.locator('[data-step="pages"]');
    await expect(pages).toHaveAttribute("aria-current", "step");
    await expect(pages).toHaveAttribute("data-state", "current");
    await expect(page.locator('[data-step="web"]')).toHaveAttribute(
      "data-state",
      "done",
    );
    await expect(page.locator('[data-step="hold"]')).toHaveAttribute(
      "data-state",
      "todo",
    );
    await expect(page.getByTestId("curator-results-waiting")).toBeVisible();
    /* 51g: no Add a note while the run is live (the server says 409). */
    await expect(page.getByRole("button", { name: "Add a note" })).toHaveCount(
      0,
    );
    /* The steps say where it is without a live region of their own. */
    const plan = page.getByTestId("curator-plan");
    await expect(
      plan.locator("[aria-live], [role=status], [role=alert]"),
    ).toHaveCount(0);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    await expect(page.locator('[data-step="hold"]')).toHaveAttribute(
      "data-state",
      "done",
    );
    await expect(page.getByTestId("curator-online-card")).toHaveCount(2);
    /* Ended: the control is there. */
    await expect(
      page.getByRole("button", { name: "Add a note" }),
    ).toBeVisible();
  });
});

/** The main column, its times masked (as `curator.spec`'s). */
async function snapshotMain(page: Page, name: string) {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    document.documentElement.dataset.stickyChrome = "off";
  });
  /* 54d: the run line's time is the server's when the test ran; its mask
   * keeps one width whatever the date. */
  await fixWidth(page, "[data-testid='curator-time']");
  await snapshotLocator(page.getByTestId("curator-main"), name, {
    soft: true,
    mask: [
      page.getByTestId("curator-numbers"),
      page.getByTestId("curator-time"),
    ],
  });
  await page.evaluate(() => {
    delete document.documentElement.dataset.stickyChrome;
  });
}
