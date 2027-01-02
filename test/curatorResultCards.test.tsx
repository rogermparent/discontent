import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

/*
 * 51d review 2–4: `/curator`'s result cards against a stubbed editor (`fetch`
 * routed per path: no editor, no model). Pinned: a decided card never goes
 * back to pending when an older answer lands (`keepDecided`); a refused
 * decision says why on its card and reads the review again; the cards and
 * the review panel never save at once; a run that held nothing settles
 * (written as it ran, or not held), never "Reading what it holds…"; and
 * asking again with another intent keeps the run's newer web tools.
 */

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push() {}, replace() {}, refresh() {} }),
}));

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const { CuratorApp } =
  await import("../websites/recipe-website/editor/src/curator/CuratorApp");
const { keepDecided, queuedPollDelay, useReview } =
  await import("../websites/recipe-website/editor/src/curator/ReviewPanel");
const {
  saveAllCalls,
  ResultCards,
  cardCallIds,
  partReview,
  importCallsFor,
  importAllDecisions,
} = await import("../websites/recipe-website/editor/src/curator/ResultCards");
const { followUpCount } =
  await import("../websites/recipe-website/editor/controller/agent/intents/onlineFollow");
const { NOTHING_KNOWN } =
  await import("../websites/recipe-website/editor/src/curator/links");
type CuratorReview =
  import("../websites/recipe-website/editor/controller/agent/review").CuratorReview;

afterEach(() => {
  vi.unstubAllGlobals();
});

const RUN = "01JD51DCARDS000000000000001";
const USAGE = {
  inputTokens: 1000,
  outputTokens: 50,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  webSearchRequests: 0,
  webFetchRequests: 0,
};
const T0 = "2026-11-28T10:00:00.000Z";

const PIE = {
  url: "https://example.com/apple-pie",
  name: "Apple Pie",
  slug: "apple-pie",
};
const TART = {
  url: "https://example.com/pear-tart",
  name: "Pear Tart",
  slug: "pear-tart",
};

interface Held {
  id: string;
  tool: string;
  phrase: string;
  input: Record<string, unknown>;
  held: Record<string, unknown>;
}

const IMPORTS: Held[] = [
  {
    id: "call_plan_6",
    tool: "recipe_import",
    phrase: "Import a recipe from example.com",
    input: { url: PIE.url },
    held: { url: PIE.url, slug: PIE.slug, name: PIE.name },
  },
  {
    id: "call_plan_7",
    tool: "recipe_import",
    phrase: "Import a recipe from example.com",
    input: { url: TART.url },
    held: { url: TART.url, slug: TART.slug, name: TART.name },
  },
];
/* A held write no card applies: the review panel shows it. */
const TAG: Held = {
  id: "call_plan_8",
  tool: "recipe_update",
  phrase: "Update Existing Recipe",
  input: { slug: "existing-recipe", recipe: { name: "Existing Recipe" } },
  held: { slug: "existing-recipe" },
};

function view({
  held,
  hold,
  newerWebTools = false,
  outcome = {},
  answer = "Two new fruit desserts.",
}: {
  held: Held[];
  hold: boolean;
  newerWebTools?: boolean;
  /** 53e: more of the online outcome (constraints, meets, alike). */
  outcome?: Record<string, unknown>;
  /** 53f: the run's answer. */
  answer?: string;
}) {
  const prompt = "2 fruit desserts I don't already have";
  const intent = {
    id: "online",
    by: "rules",
    why: "you asked for recipes you don't have",
  };
  const transcript: Record<string, unknown>[] = [
    {
      t: T0,
      type: "start",
      job: RUN,
      model: "claude-sonnet-5",
      api: "anthropic",
      tools: ["recipe_import"],
      ...(hold ? { hold: true } : {}),
      intent,
    },
    {
      t: T0,
      type: "message",
      job: RUN,
      message: { role: "user", text: prompt },
    },
  ];
  for (const call of held) {
    transcript.push(
      {
        t: T0,
        type: "message",
        job: RUN,
        message: {
          role: "assistant",
          text: "",
          toolCalls: [{ id: call.id, name: call.tool, input: call.input }],
        },
      },
      {
        t: T0,
        type: "message",
        job: RUN,
        message: {
          role: "tool",
          toolCallId: call.id,
          name: call.tool,
          content: JSON.stringify({ held: true }),
          held: call.held,
        },
      },
    );
  }
  transcript.push(
    {
      t: T0,
      type: "message",
      job: RUN,
      message: { role: "assistant", text: answer, toolCalls: [] },
    },
    {
      t: T0,
      type: "end",
      job: RUN,
      stop: "done",
      usage: USAGE,
      model: "claude-sonnet-5",
      api: "anthropic",
      turns: 2,
      toolCalls: held.length,
      trimmed: 0,
      durationMs: 1_000,
    },
  );
  return {
    job: RUN,
    live: false,
    lines: [],
    next: 0,
    transcript,
    transcriptNext: transcript.length,
    meta: {
      id: RUN,
      kind: "agent",
      label: `ask: ${prompt}`,
      status: "done",
      queuedAt: Date.parse(T0),
      startedAt: Date.parse(T0),
      endedAt: Date.parse(T0) + 1_000,
      spec: {
        kind: "agent",
        prompt,
        intent: "auto",
        ...(hold ? { hold: true } : {}),
        ...(newerWebTools ? { newerWebTools: true } : {}),
      },
      result: {
        text: answer,
        stopReason: "done",
        usage: USAGE,
        intent,
        outcome: {
          kind: "online",
          subject: "fruit desserts",
          count: 2,
          proposed: [PIE, TART],
          close: [],
          had: [],
          ...outcome,
        },
      },
    },
  };
}

function reviewOf(held: Held[], states: Map<string, string>): CuratorReview {
  const calls = held.map((call) => ({
    id: call.id,
    job: RUN,
    tool: call.tool,
    phrase: call.phrase,
    input: call.input,
    held: call.held,
    state: states.get(call.id) ?? "pending",
  }));
  return {
    calls,
    pending: calls.filter((call) => call.state === "pending").length,
    live: false,
  } as unknown as CuratorReview;
}

/**
 * The editor, stubbed: the run view, its review (GET and POST, `onPost`
 * deciding each POST's answer), no changes, and `POST /api/agent`.
 */
function stubEditor(
  run: ReturnType<typeof view>,
  held: Held[],
  onPost?: (
    decisions: { call: string; apply: boolean }[],
    states: Map<string, string>,
  ) => Promise<Response | undefined> | Response | undefined,
) {
  const states = new Map<string, string>();
  const seen = {
    reviewReads: 0,
    posts: [] as unknown[],
    started: [] as unknown[],
  };
  const fetchMock = vi.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input), "http://editor");
      const method = init?.method ?? "GET";
      if (url.pathname === "/api/agent" && method === "POST") {
        seen.started.push(JSON.parse(String(init?.body)));
        return Response.json(
          { job: "01NEW", status: "running" },
          { status: 202 },
        );
      }
      if (url.pathname === `/api/agent/${RUN}/review`) {
        if (method === "POST") {
          const body = JSON.parse(String(init?.body)) as {
            decisions: { call: string; apply: boolean }[];
          };
          seen.posts.push(body);
          const answer = await onPost?.(body.decisions, states);
          if (answer) return answer;
          for (const decision of body.decisions) {
            states.set(decision.call, decision.apply ? "applied" : "discarded");
          }
          return Response.json(reviewOf(held, states));
        }
        seen.reviewReads += 1;
        return Response.json(reviewOf(held, states));
      }
      if (url.pathname === `/api/agent/${RUN}/changes`) {
        return Response.json({ error: { message: "none" } }, { status: 404 });
      }
      if (url.pathname === `/api/agent/${RUN}`) {
        const from = Number(url.searchParams.get("transcriptFrom") ?? 0);
        return Response.json({
          ...run,
          transcript: run.transcript.slice(from),
        });
      }
      throw new Error(`unexpected ${method} ${url.pathname}`);
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  return { states, seen };
}

function renderRun() {
  return render(
    <CuratorApp
      setup={{
        model: "Claude Sonnet 5 through the API",
        api: "anthropic",
        search: true,
        newerWebTools: true,
      }}
      run={RUN}
      maxPrompt={4_000}
      maxTurns={40}
    />,
  );
}

const cards = () => screen.findAllByTestId("curator-online-card");

describe("a card's decision (51d review 2)", () => {
  it("is never undone by an older answer", () => {
    const states = new Map([["call_plan_6", "applied"]]);
    const decided = reviewOf(IMPORTS, states);
    const stale = reviewOf(IMPORTS, new Map());
    const kept = keepDecided(decided, stale);
    expect(kept.calls.map((call) => call.state)).toEqual([
      "applied",
      "pending",
    ]);
    expect(kept.pending).toBe(1);
    /* Newer news still lands. */
    const later = reviewOf(
      IMPORTS,
      new Map([
        ["call_plan_6", "applied"],
        ["call_plan_7", "discarded"],
      ]),
    );
    expect(keepDecided(decided, later)).toBe(later);
    expect(keepDecided(undefined, stale)).toBe(stale);
  });

  it("says why on its card when refused, applies nothing, and reads the review again", async () => {
    const run = view({ held: IMPORTS, hold: true });
    const { seen, states } = stubEditor(run, IMPORTS, () =>
      Response.json(
        {
          error: {
            code: "validation",
            message: "Import a recipe from example.com was already reviewed.",
          },
        },
        { status: 400 },
      ),
    );
    renderRun();
    const [pie] = await cards();
    const importPie = await within(pie).findByRole("button", {
      name: "Import Apple Pie",
    });
    await waitFor(() => expect(seen.reviewReads).toBe(1));
    await act(async () => {
      fireEvent.click(importPie);
    });
    expect(await within(pie).findByRole("alert")).toHaveTextContent(
      "Import a recipe from example.com was already reviewed.",
    );
    expect(states.size).toBe(0);
    expect(pie).toHaveAttribute("data-state", "pending");
    await waitFor(() => expect(seen.reviewReads).toBe(2));
    expect(
      within(pie).getByRole("button", { name: "Import Apple Pie" }),
    ).toBeEnabled();
  });

  it("waits while the review panel saves, and the panel waits for a card", async () => {
    const held = [...IMPORTS, TAG];
    const run = view({ held, hold: true });
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { seen } = stubEditor(run, held, async (decisions) => {
      if (decisions[0]?.call === "call_plan_6") await gate;
      return undefined;
    });
    renderRun();
    const [pie, tart] = await cards();
    const panel = await screen.findByTestId("curator-review");
    const save = await within(panel).findByRole("button", {
      name: "Save 1 change",
    });
    expect(save).toBeEnabled();

    /* A card saving: the panel waits. */
    act(() => {
      fireEvent.click(
        within(pie).getByRole("button", { name: "Import Apple Pie" }),
      );
    });
    await waitFor(() => expect(save).toBeDisabled());
    /* 62k: an Import is queued, so another card's Import never waits for
     * it; the card being sent waits for its own answer. */
    expect(
      within(tart).getByRole("button", { name: "Import Pear Tart" }),
    ).toBeEnabled();
    expect(
      within(pie).getByRole("button", { name: "Import Apple Pie" }),
    ).toBeDisabled();
    await act(async () => {
      release();
      await gate;
    });
    await waitFor(() => expect(save).toBeEnabled());
    expect(pie).toHaveAttribute("data-state", "applied");

    /* The panel saving: the cards wait. */
    let releasePanel: () => void = () => {};
    const panelGate = new Promise<void>((resolve) => {
      releasePanel = resolve;
    });
    vi.mocked(fetch).mockClear();
    const { seen: later } = stubEditor(run, held, async (decisions, states) => {
      if (decisions[0]?.call === "call_plan_8") await panelGate;
      states.set("call_plan_6", "applied");
      return undefined;
    });
    act(() => {
      fireEvent.click(save);
    });
    await waitFor(() =>
      expect(
        within(tart).getByRole("button", { name: "Import Pear Tart" }),
      ).toBeDisabled(),
    );
    await act(async () => {
      releasePanel();
      await panelGate;
    });
    await waitFor(() =>
      expect(
        within(tart).getByRole("button", { name: "Import Pear Tart" }),
      ).toBeEnabled(),
    );
    expect(seen.posts).toHaveLength(1);
    expect(later.posts).toEqual([
      { decisions: [{ call: "call_plan_8", apply: true }] },
    ]);
    /* The first card stays applied. */
    expect(pie).toHaveAttribute("data-state", "applied");
  });
});

describe("a run that held nothing (51d review 3)", () => {
  it("shows what it wrote as written, when it didn't hold", async () => {
    stubEditor(view({ held: [], hold: false }), []);
    renderRun();
    const [pie, tart] = await cards();
    for (const card of [pie, tart]) {
      expect(card).toHaveAttribute("data-state", "written");
      expect(within(card).getByTestId("curator-card-state")).toHaveTextContent(
        "Imported. Open it",
      );
      expect(within(card).queryByRole("button")).toBeNull();
    }
    expect(screen.getByTestId("curator-results")).toHaveTextContent(
      "Imported 2 new",
    );
    expect(screen.queryByText("Reading what it holds…")).toBeNull();
  });

  it("says a held run's card isn't held, never reading", async () => {
    const { seen } = stubEditor(view({ held: [], hold: true }), []);
    renderRun();
    const [pie] = await cards();
    expect(within(pie).getByTestId("curator-card-state")).toHaveTextContent(
      "Not held for review.",
    );
    expect(seen.reviewReads).toBe(0);
  });
});

describe("what a pick meets, and the same dish left out (53e)", () => {
  it("says each judged card's meets and misses, and lists the pages of one dish", async () => {
    stubEditor(
      view({
        held: IMPORTS,
        hold: true,
        outcome: {
          constraints: ["apples", "a lattice top"],
          proposed: [
            { ...PIE, meets: ["apples"], misses: ["a lattice top"] },
            TART,
          ],
          alike: [
            {
              url: "https://other.example/classic-apple-pie",
              name: "Classic Apple Pie",
              like: { url: PIE.url, name: PIE.name, site: "example.com" },
            },
          ],
        },
      }),
      IMPORTS,
    );
    renderRun();
    const [pie, tart] = await cards();
    expect(within(pie).getByTestId("curator-meets")).toHaveTextContent(
      "Meets “apples”; misses “a lattice top”.",
    );
    expect(within(tart).queryByTestId("curator-meets")).toBeNull();
    const alike = screen.getByTestId("curator-alike");
    expect(alike).toHaveTextContent("The same dish as one above, left out:");
    expect(alike).toHaveTextContent(
      "Classic Apple Pie, like “Apple Pie” from example.com",
    );
    expect(
      within(alike).getByRole("link", { name: /Classic Apple Pie/ }),
    ).toHaveAttribute("href", "https://other.example/classic-apple-pie");
  });
});

describe("a near twin replaced, and what was left out (R39)", () => {
  it("says whose place a card takes, and lists what is not what was asked", async () => {
    stubEditor(
      view({
        held: IMPORTS,
        hold: true,
        outcome: {
          proposed: [
            PIE,
            {
              ...TART,
              inPlaceOf: { name: "Dutch Apple Pie", like: "Apple Pie" },
            },
          ],
          alike: [
            {
              url: "https://pies.example.com/dutch",
              name: "Dutch Apple Pie",
              like: { url: PIE.url, name: PIE.name, site: "example.com" },
              looked: true,
              by: { url: TART.url, name: TART.name, site: "example.com" },
            },
          ],
          offAsk: [
            {
              url: "https://pies.example.com/quiche",
              name: "Quiche",
              why: "it is no dessert",
            },
          ],
        },
      }),
      IMPORTS,
    );
    renderRun();
    const [pie, tart] = await cards();
    expect(within(pie).queryByTestId("curator-in-place-of")).toBeNull();
    expect(within(tart).getByTestId("curator-in-place-of").textContent).toBe(
      "In place of “Dutch Apple Pie”, the same dish as “Apple Pie”.",
    );
    expect(screen.getByTestId("curator-alike").textContent).toContain(
      "In its place: “Pear Tart”",
    );
    expect(screen.getByTestId("curator-off-ask").textContent).toContain(
      "Quiche: it is no dessert.",
    );
  });
});

describe("web search down (53f)", () => {
  it("heads the cards “Web search returned nothing”, never “No new”, and says which engines", async () => {
    stubEditor(
      view({
        held: [],
        hold: true,
        answer: [
          "Web search returned nothing for “fruit desserts”, so I could not look for new recipes. That is not “you have them all”: no page was found to compare with yours.",
          "",
          "**Heads up:** Every web search returned nothing; the search service says these engines did not answer: duckduckgo (CAPTCHA). Ask again later.",
        ].join("\n"),
        outcome: {
          proposed: [],
          searchDown: true,
          unresponsive: [{ engine: "duckduckgo", reason: "CAPTCHA" }],
        },
      }),
      [],
    );
    renderRun();
    const results = await screen.findByTestId("curator-results");
    await waitFor(() =>
      expect(within(results).getByTestId("curator-online")).toHaveTextContent(
        "Web search returned nothing",
      ),
    );
    expect(results).not.toHaveTextContent("No new");
    expect(results).toHaveTextContent("duckduckgo (CAPTCHA)");
    expect(screen.queryAllByTestId("curator-online-card")).toEqual([]);
  });
});

describe("a search that came up short because something refused it", () => {
  const SHORT = {
    count: 4,
    unresponsive: [{ engine: "brave", reason: "Suspended: too many requests" }],
    wishes: [
      { id: "w1", text: "no dairy", kind: "must", about: "diet", by: "ask" },
    ],
  };
  const SENT = [{ id: "w1", text: "no dairy", kind: "must", by: "ask" }];
  const again = async () =>
    within(await screen.findByTestId("curator-search-again")).getByRole(
      "button",
    );

  it("tries again for the ones still missing, as a follow-up that leaves out what it showed", async () => {
    const { seen } = stubEditor(
      view({ held: IMPORTS, hold: true, outcome: SHORT }),
      IMPORTS,
    );
    renderRun();
    const button = await again();
    expect(button).toHaveTextContent("Try again for 2 more");
    expect(button).toHaveAccessibleDescription(
      "Searches again and leaves out what it already showed you. What refused may refuse again for a while, so it can work better later.",
    );
    /* Nothing runs by itself: an ask can cost. */
    expect(seen.started).toEqual([]);
    await act(async () => {
      fireEvent.click(button);
    });
    expect(seen.started).toEqual([
      {
        prompt: "Find 2 more",
        runId: RUN,
        intent: "online",
        wishes: SENT,
        hold: true,
      },
    ]);
    expect(followUpCount("Find 2 more")).toBe(2);
  });

  it("asks the same again when it found none", async () => {
    const { seen } = stubEditor(
      view({
        held: [],
        hold: true,
        outcome: {
          ...SHORT,
          proposed: [],
          unresponsive: [],
          refusedSites: [{ site: "example.com", status: 403 }],
        },
      }),
      [],
    );
    renderRun();
    const button = await again();
    expect(button).toHaveTextContent(/^Try again$/);
    await act(async () => {
      fireEvent.click(button);
    });
    expect(seen.started).toEqual([
      {
        prompt: "2 fruit desserts I don't already have",
        intent: "online",
        wishes: SENT,
        hold: true,
      },
    ]);
  });

  it("offers none when nothing refused, or when it found them all", async () => {
    for (const outcome of [
      { ...SHORT, unresponsive: [] },
      { ...SHORT, count: 2 },
    ]) {
      stubEditor(view({ held: IMPORTS, hold: true, outcome }), IMPORTS);
      const { unmount } = renderRun();
      await cards();
      expect(screen.queryByTestId("curator-search-again")).toBeNull();
      unmount();
    }
  });
});

describe("asking again with another intent (51d review 4)", () => {
  it("keeps the run's newer web tools", async () => {
    const { seen } = stubEditor(
      view({ held: [], hold: true, newerWebTools: true }),
      [],
    );
    renderRun();
    /* "Just ask": the kind is a part of "How I read it", behind a tap. */
    fireEvent.click(
      within(await screen.findByTestId("curator-tile-kind")).getByRole(
        "button",
      ),
    );
    const row = screen.getByTestId("curator-run-intents");
    const organize = within(row).getByRole("button", {
      name: "Organize and tag",
    });
    await waitFor(() => expect(organize).toBeEnabled());
    await act(async () => {
      fireEvent.click(organize);
    });
    await waitFor(() => expect(seen.started).toHaveLength(1));
    expect(seen.started[0]).toEqual({
      prompt: "2 fruit desserts I don't already have",
      newerWebTools: true,
      intent: "organize",
      hold: true,
    });
  });
});

describe("Save all never sends both of a pair (56a × 56c)", () => {
  type Call = CuratorReview["calls"][number];
  const call = (id: string, extra: Partial<Call> = {}): Call => ({
    id,
    job: "01JD56CSAVEALL000000000001",
    tool: "group_remove_item",
    phrase: id,
    input: {},
    held: {},
    state: "pending",
    ...extra,
  });
  const change = (id: string) =>
    ({ call: id, proposed: true }) as unknown as Parameters<
      typeof saveAllCalls
    >[0][number];

  it("leaves out the other choice of a pair, and what is decided", () => {
    const review: CuratorReview = {
      calls: [
        call("a"),
        call("set", { tool: "group_set_items" }),
        call("create", {
          tool: "group_create",
          held: { alternativeTo: "set" },
        }),
        call("done", { state: "applied" }),
      ],
      pending: 3,
      live: false,
    };
    expect(
      saveAllCalls(["a", "set", "create", "done"].map(change), review),
    ).toEqual(["a", "set"]);
    /* With its first already decided, the other is the row's to save. */
    expect(saveAllCalls(["a", "create"].map(change), review)).toEqual([
      "a",
      "create",
    ]);
  });
});

describe('"Get ready to cook" has Save all for two or more recipes (71h)', () => {
  type Call = CuratorReview["calls"][number];
  const JOB = "01JD71HREADY00000000000001";
  const recipe = (slug: string, call?: string) => ({
    slug,
    name: slug,
    asked: slug,
    how: "name" as const,
    ...(call ? { call } : { already: true as const }),
    proposed: !!call,
    groups: { status: "done" as const, said: "", before: [], after: [] },
    uses: { status: "already" as const, said: "", steps: [] },
    times: { status: "already" as const, said: "", before: {}, after: {} },
    cookView: {
      before: { groups: 0, steps: 3, stepsKnown: 0, timers: 0 },
      after: { groups: 2, steps: 3, stepsKnown: 3, timers: 0 },
    },
  });
  const held = (id: string, extra: Partial<Call> = {}): Call => ({
    id,
    job: JOB,
    tool: "recipe_update",
    phrase: id,
    input: {},
    held: {},
    state: "pending",
    ...extra,
  });
  const show = (
    recipes: ReturnType<typeof recipe>[],
    calls: Call[],
    onReviewed = vi.fn(),
  ) => {
    render(
      <ResultCards
        id={JOB}
        outcome={
          { kind: "ready", recipes, notes: [] } as unknown as Parameters<
            typeof ResultCards
          >[0]["outcome"]
        }
        headsUps={[]}
        review={{ calls, pending: calls.length, live: false }}
        cardReview={{ onReviewed }}
        held="held"
        model="qwen3.5:9b"
        live={false}
        known={NOTHING_KNOWN}
      />,
    );
    return onReviewed;
  };

  it("saves every update still held in one review, and says one that failed", async () => {
    const posts: unknown[] = [];
    const answer: CuratorReview = {
      calls: [
        held("call_plan_1", { state: "applied" }),
        held("call_plan_2", { state: "failed", error: "changed since" }),
      ],
      pending: 0,
      live: false,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "POST" && String(url).endsWith("/review")) {
          posts.push(JSON.parse(String(init.body)));
          return Response.json(answer);
        }
        return Response.json({});
      }),
    );
    const onReviewed = show(
      [
        recipe("pizza", "call_plan_1"),
        recipe("gravy"),
        recipe("linzers", "call_plan_2"),
      ],
      [held("call_plan_1"), held("call_plan_2")],
    );
    fireEvent.click(screen.getByRole("button", { name: "Save all" }));
    await waitFor(() =>
      expect(screen.getByTestId("curator-save-all-status").textContent).toBe(
        "Saved 1, 1 failed.",
      ),
    );
    expect(posts).toEqual([
      {
        decisions: [
          { call: "call_plan_1", apply: true },
          { call: "call_plan_2", apply: true },
        ],
      },
    ]);
    expect(onReviewed).toHaveBeenCalledWith(answer);
  });

  it("offers none for one recipe", () => {
    show(
      [recipe("pizza", "call_plan_1"), recipe("gravy")],
      [held("call_plan_1")],
    );
    expect(screen.queryByRole("button", { name: "Save all" })).toBeNull();
  });
});

describe("a compound ask's part cards see only their own calls (56b review 5–6)", () => {
  type Call = CuratorReview["calls"][number];
  const JOB = "01JD56BPARTS0000000000001";
  /* Part 1's create failed, so the review holds only part 2's: once, a
   * plan card took "the only group_create" whatever part it was in. */
  const create: Call = {
    id: "call_plan_9",
    job: JOB,
    tool: "group_create",
    phrase: "Create “Christmas 2026”",
    input: { group: { slug: "christmas-2026", name: "Christmas 2026" } },
    held: {},
    state: "pending",
  };
  const review: CuratorReview = { calls: [create], pending: 1, live: false };
  const plan = (name: string, slug: string) => ({
    kind: "plan" as const,
    name,
    slug,
    tags: [],
    items: [{ slug: "glazed-ham", label: "Main", name: "Glazed Ham" }],
    unresolved: [],
    ambiguous: [],
    empty: [],
    proposed: true,
  });
  const outcome = {
    kind: "parts" as const,
    parts: [
      {
        ask: "give me a plan for 8",
        intent: "plan" as const,
        text: "A meal plan.",
        calls: ["call_plan_2", "call_plan_5"],
        /* Its held slug isn't the review's: no slug match either. */
        outcome: plan("Thanksgiving 2026", "thanksgiving-2026"),
      },
      {
        ask: "give me a Christmas plan for 6",
        intent: "plan" as const,
        text: "A meal plan.",
        calls: ["call_plan_6", "call_plan_9"],
        outcome: plan("Christmas 2026", "christmas-2026-x"),
      },
    ],
  };

  it("filters the review to the part's calls", () => {
    expect(partReview(review, outcome.parts[0])).toEqual({
      calls: [],
      pending: 0,
      live: false,
    });
    expect(partReview(review, outcome.parts[1])?.calls).toEqual([create]);
    expect(partReview(undefined, outcome.parts[1])).toBeUndefined();
    /* The run's cards apply part 2's create once, by part 2's card. */
    expect([...cardCallIds(outcome, review)]).toEqual(["call_plan_9"]);
  });

  it("never lets one part's card show or post another part's call, and nests its headings", () => {
    render(
      <ResultCards
        id={JOB}
        outcome={outcome}
        headsUps={[]}
        review={review}
        cardReview={{ onReviewed() {} }}
        held="held"
        model="qwen3.5:9b"
        live={false}
        known={NOTHING_KNOWN}
      />,
    );
    const [first, second] = screen.getAllByTestId("curator-part");
    expect(
      within(first).queryByRole("button", {
        name: "Approve Thanksgiving 2026",
      }),
    ).toBeNull();
    expect(within(first).queryAllByRole("button")).toEqual([]);
    expect(
      within(second).getByRole("button", { name: "Approve Christmas 2026" }),
    ).toBeTruthy();
    /* The part's heading is an h3; its cards' own headings are h4s. */
    expect(
      within(second).getByRole("heading", {
        level: 3,
        name: /Give me a Christmas plan for 6/,
      }),
    ).toBeTruthy();
    expect(
      within(second).getByRole("heading", {
        level: 4,
        name: "A meal plan, held for your OK",
      }),
    ).toBeTruthy();
    expect(within(second).queryAllByRole("heading", { level: 3 })).toHaveLength(
      1,
    );
  });
});

describe("an online part's cards show the curator's import as a standalone search's (57b)", () => {
  type Call = CuratorReview["calls"][number];
  const JOB = "01JD57BPARTS0000000000001";
  const COMMIT = "0123456789abcdef0123456789abcdef01234567";
  const imported = (id: string, page: typeof PIE, extra: Partial<Call> = {}) =>
    ({
      id,
      job: JOB,
      tool: "recipe_import",
      phrase: `Import ${page.url}`,
      input: { url: page.url },
      held: { url: page.url, slug: page.slug, name: page.name },
      state: "pending",
      ...extra,
    }) as Call;
  /* The curator imported the pie itself (a preferred source); the tart waits. */
  const pie = imported("call_plan_3", PIE, {
    state: "applied",
    auto: { by: "curator", rule: "preferred-source", site: "example.com" },
    commit: COMMIT,
  } as Partial<Call>);
  const tart = imported("call_plan_4", TART);
  /* Part 2's own held write: a plan's create. */
  const create = {
    id: "call_plan_6",
    job: JOB,
    tool: "group_create",
    phrase: "Create “Christmas 2026”",
    input: { group: { slug: "christmas-2026", name: "Christmas 2026" } },
    held: {},
    state: "pending",
  } as Call;
  const online = {
    kind: "online" as const,
    subject: "fruit desserts",
    count: 2,
    proposed: [
      { ...PIE, call: "call_plan_3", why: "a classic" },
      { ...TART, call: "call_plan_4", why: "pears in season" },
    ],
    close: [],
    had: [],
    auto: [
      {
        call: "call_plan_3",
        url: PIE.url,
        site: "example.com",
        state: "applied" as const,
        slug: PIE.slug,
        commit: COMMIT,
      },
    ],
  };
  const outcome = {
    kind: "parts" as const,
    parts: [
      {
        ask: "2 fruit desserts I don't already have",
        intent: "online" as const,
        text: "2 new “fruit desserts” recipes.",
        calls: ["call_plan_1", "call_plan_2", "call_plan_3", "call_plan_4"],
        outcome: online,
      },
      {
        ask: "give me a Christmas plan for 6",
        intent: "plan" as const,
        text: "A meal plan.",
        calls: ["call_plan_5", "call_plan_6"],
        outcome: {
          kind: "plan" as const,
          name: "Christmas 2026",
          slug: "christmas-2026",
          tags: [],
          items: [{ slug: "glazed-ham", label: "Main", name: "Glazed Ham" }],
          unresolved: [],
          ambiguous: [],
          empty: [],
          proposed: true,
        },
      },
    ],
  };
  const cardsOf = (root: HTMLElement) =>
    within(root)
      .getAllByTestId("curator-online-card")
      .map((card) => ({
        state: card.getAttribute("data-state"),
        by: card.getAttribute("data-approved-by"),
        text: card.textContent,
        buttons: within(card)
          .queryAllByRole("button")
          .map((button) => button.textContent),
      }));
  const props = {
    id: JOB,
    headsUps: [],
    cardReview: { onReviewed() {} },
    held: "held" as const,
    model: "qwen3.5:9b",
    live: false,
    known: NOTHING_KNOWN,
  };

  it("draws the part's online cards exactly as the same search's on its own", () => {
    const alone = render(
      <ResultCards
        {...props}
        outcome={online}
        review={{ calls: [pie, tart], pending: 1, live: false }}
      />,
    );
    const standalone = cardsOf(alone.container);
    alone.unmount();
    expect(standalone.map((card) => [card.state, card.by])).toEqual([
      ["applied", "curator"],
      ["pending", null],
    ]);
    expect(standalone[0].text).toContain("Approved by the curator");
    expect(standalone[0].text).toContain("Undo in Git");
    expect(standalone[0].buttons).toEqual([]);
    expect(standalone[1].buttons.length).toBeGreaterThan(0);

    const both = render(
      <ResultCards
        {...props}
        outcome={outcome}
        review={{ calls: [pie, tart, create], pending: 2, live: false }}
      />,
    );
    try {
      const [first, second] = within(both.container).getAllByTestId(
        "curator-part",
      );
      expect(cardsOf(first)).toEqual(standalone);
      /* Part 2 keeps its own held write, to save or skip by itself. */
      expect(
        within(second).getByRole("button", { name: "Approve Christmas 2026" }),
      ).toBeTruthy();
      /* The curator's import is its card's, never the review panel's. */
      expect(
        [
          ...cardCallIds(outcome, {
            calls: [pie, tart, create],
            pending: 2,
            live: false,
          }),
        ].sort(),
      ).toEqual(["call_plan_3", "call_plan_4", "call_plan_6"]);
    } finally {
      both.unmount();
    }
  });
});

describe("a follow-up's held imports find their page's card (57d review 5)", () => {
  type Call = CuratorReview["calls"][number];
  const JOB = "01JD57DCARDS0000000000001";
  const call = (id: string, url: string, extra: Partial<Call> = {}): Call => ({
    id,
    job: JOB,
    tool: "recipe_import",
    phrase: `Import ${url}`,
    input: { url },
    held: { url, name: url.includes("pie") ? PIE.name : TART.name },
    state: "pending",
    ...extra,
  });
  /* A pick shown before, and a loop follow-up's `?utm=…` spelling of it. */
  const UTM = `${PIE.url}/?utm_source=feed`;
  const outcome = {
    kind: "online" as const,
    subject: "fruit desserts",
    count: 1,
    proposed: [TART],
    close: [],
    had: [],
    followUp: { after: "2 fruit desserts", shown: [PIE] },
  };

  it("62k: Import all queues each card's pending import, skips its duplicates, and leaves a taken slug's to the person", () => {
    const review: CuratorReview = {
      calls: [
        call("call_plan_2", PIE.url),
        call("toolu_01", UTM),
        call("call_plan_5", TART.url),
      ],
      pending: 3,
      live: false,
    };
    expect(importAllDecisions([TART.url, PIE.url], review)).toEqual([
      { call: "call_plan_5", apply: true, queue: true },
      { call: "call_plan_2", apply: true, queue: true },
      { call: "toolu_01", apply: false },
    ]);
    /* Queued already, or a slug taken (its "Import as …" is a choice). */
    const later: CuratorReview = {
      calls: [
        call("call_plan_2", PIE.url, { state: "queued" }),
        call("call_plan_5", TART.url, {
          offerSlug: "tart-example",
          taken: { slug: "tart", name: "Your Tart" },
        }),
      ],
      pending: 1,
      live: false,
    };
    expect(importAllDecisions([TART.url, PIE.url], later)).toEqual([]);
  });

  it("62k: a queued call never shows pending again, nor queued once it landed", () => {
    const at = (state: string, decidedAt?: number) =>
      ({
        calls: [
          call("call_plan_2", PIE.url, {
            state,
            ...(decidedAt !== undefined ? { decidedAt } : {}),
          } as Partial<Call>),
        ],
        pending: state === "pending" ? 1 : 0,
        live: false,
      }) as CuratorReview;
    expect(keepDecided(at("queued", 1), at("pending")).calls[0].state).toBe(
      "queued",
    );
    expect(keepDecided(at("applied", 1), at("queued", 1)).calls[0].state).toBe(
      "applied",
    );
    /* Forward: queued lands, or fails. */
    expect(keepDecided(at("queued", 1), at("applied", 1)).calls[0].state).toBe(
      "applied",
    );
    expect(keepDecided(at("queued", 1), at("failed", 1)).calls[0].state).toBe(
      "failed",
    );
    /* Review finding 4: a Retry (a newer decision) is queued over the
     * failure it retries — and a read sent before the Retry, answered
     * after it, never shows the older failure again. */
    expect(keepDecided(at("failed", 1), at("queued", 2)).calls[0].state).toBe(
      "queued",
    );
    const retried = at("queued", 2);
    expect(keepDecided(retried, at("failed", 1))).toEqual(retried);
    /* The retry fails in its turn: the newer failure shows. */
    expect(keepDecided(retried, at("failed", 2)).calls[0].state).toBe("failed");
  });

  it("62k: the poll goes on after failed reads, more slowly, and stops when nothing is queued", async () => {
    vi.useFakeTimers();
    try {
      expect([0, 1, 2, 3, 4, 9].map(queuedPollDelay)).toEqual([
        2_000, 4_000, 8_000, 16_000, 30_000, 30_000,
      ]);
      const at = (state: string) =>
        ({
          calls: [
            call("call_plan_2", PIE.url, {
              state,
              decidedAt: 1,
            } as Partial<Call>),
          ],
          pending: 0,
          live: false,
        }) as CuratorReview;
      /* Queued; then the editor restarts (a 502, then no answer at all);
       * then it answers again, still queued; then landed. */
      /* Plain answers, not undici's (their bodies may wait on timers). */
      const ok = (review: CuratorReview) =>
        ({ ok: true, status: 200, json: async () => review }) as Response;
      const answers: (() => Response)[] = [
        () => ok(at("queued")),
        () => ({ ok: false, status: 502, json: async () => ({}) }) as Response,
        () => {
          throw new TypeError("Failed to fetch");
        },
        () => ok(at("queued")),
        () => ok(at("applied")),
      ];
      const reads = vi.fn(async () => {
        const next = answers.shift();
        if (!next) throw new Error("read once too often");
        return next();
      });
      vi.stubGlobal("fetch", reads);
      const { result } = renderHook(() => useReview(JOB, "k", true));
      /* Advance, then let each read's answer and its effects settle. */
      const tick = async (ms: number) => {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(ms);
        });
        for (let i = 0; i < 3; i += 1) {
          await act(async () => {
            await vi.advanceTimersByTimeAsync(0);
          });
        }
      };
      await tick(0);
      expect(reads).toHaveBeenCalledTimes(1);
      expect(result.current.review?.calls[0].state).toBe("queued");
      await tick(2_000);
      expect(reads).toHaveBeenCalledTimes(2);
      /* The 502: the next read 4 s on, not never. */
      await tick(3_999);
      expect(reads).toHaveBeenCalledTimes(2);
      await tick(1);
      expect(reads).toHaveBeenCalledTimes(3);
      /* No answer at all: 8 s on. */
      await tick(8_000);
      expect(reads).toHaveBeenCalledTimes(4);
      expect(result.current.review?.calls[0].state).toBe("queued");
      /* Answered again: back to every 2 s. */
      await tick(2_000);
      expect(reads).toHaveBeenCalledTimes(5);
      expect(result.current.review?.calls[0].state).toBe("applied");
      /* Nothing queued: no more reads. */
      await tick(60_000);
      expect(reads).toHaveBeenCalledTimes(5);
    } finally {
      vi.useRealTimers();
    }
  });

  it("62k: an Import whose job failed or was cancelled shows Failed with Retry, which queues it again", async () => {
    const review: CuratorReview = {
      calls: [
        call("call_plan_2", PIE.url, {
          state: "failed",
          decidedAt: 1,
          error: "cancelled: the job was cancelled",
          importJob: "01JD62K0J0B000000000000002",
        }),
        call("call_plan_5", TART.url, {
          state: "failed",
          decidedAt: 1,
          error: "import_failed: no recipe on the page",
          importJob: "01JD62K0J0B000000000000005",
        }),
      ],
      pending: 0,
      live: false,
    };
    const posts: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: unknown, init?: RequestInit) => {
        if (init?.method === "POST") posts.push(JSON.parse(String(init.body)));
        return Response.json(review);
      }),
    );
    render(
      <ResultCards
        id={JOB}
        outcome={{
          kind: "online",
          subject: "fruit desserts",
          count: 2,
          proposed: [PIE, TART],
          close: [],
          had: [],
        }}
        headsUps={[]}
        review={review}
        cardReview={{ onReviewed() {} }}
        held="held"
        model="qwen3.5:9b"
        live={false}
        known={NOTHING_KNOWN}
      />,
    );
    const pie = screen.getByRole("button", {
      name: `Retry importing ${PIE.name}`,
    });
    expect(
      screen.getByRole("button", { name: `Retry importing ${TART.name}` }),
    ).toBeEnabled();
    fireEvent.click(pie);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({
      decisions: [
        { call: "call_plan_2", apply: true, retry: true, queue: true },
      ],
    });
  });

  it("claims every spelling of a page, its pending one first", () => {
    const review: CuratorReview = {
      calls: [
        call("call_plan_2", PIE.url, { state: "discarded" }),
        call("toolu_01", UTM),
        call("call_plan_5", TART.url),
      ],
      pending: 2,
      live: false,
    };
    expect([...cardCallIds(outcome, review)].sort()).toEqual([
      "call_plan_2",
      "call_plan_5",
      "toolu_01",
    ]);
    expect(importCallsFor(review, PIE.url).map((each) => each.id)).toEqual([
      "toolu_01",
      "call_plan_2",
    ]);
    expect(importCallsFor(review, "https://example.com/plum-cake")).toEqual([]);
  });

  it("skips a pending duplicate with the card's own decision", async () => {
    const review: CuratorReview = {
      calls: [
        call("call_plan_2", PIE.url),
        call("toolu_01", UTM),
        call("call_plan_5", TART.url),
      ],
      pending: 3,
      live: false,
    };
    const posts: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: unknown, init?: RequestInit) => {
        posts.push(JSON.parse(String(init?.body)));
        return Response.json(review);
      }),
    );
    render(
      <ResultCards
        id={JOB}
        outcome={outcome}
        headsUps={[]}
        review={review}
        cardReview={{ onReviewed() {} }}
        held="held"
        model="qwen3.5:9b"
        live={false}
        known={NOTHING_KNOWN}
      />,
    );
    const before = screen.getByTestId("curator-shown-before");
    fireEvent.click(
      within(before).getByRole("button", { name: `Import ${PIE.name}` }),
    );
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({
      decisions: [
        { call: "call_plan_2", apply: true, queue: true },
        { call: "toolu_01", apply: false },
      ],
    });
  });
});
