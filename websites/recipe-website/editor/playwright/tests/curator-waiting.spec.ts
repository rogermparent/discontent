import type { Route } from "@playwright/test";
import { test, expect, type Page } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";
import { fixWidth, snapshotLocator } from "../support/visual";

/*
 * 65e (Roger's x01 and x04 on the 63 confirm page): "Waiting on you" —
 * variant B, since 66c its own view of the curator's wizard
 * (`/curator?show=waiting`, the bar's "Waiting on you (N)") — every held change across the recent runs,
 * grouped by the line that held it, ticked where sure, one bar to import
 * or skip the ticked; the picked row in full beside the list on a wide
 * screen; and variant C, one at a time, as a modal over the list (a phone's
 * way in, and the whole backlog's walk, oldest first).
 *
 * The cross-run list is **stubbed** (`GET /api/agent/waiting`, in the
 * shapes `waiting.ts` ships, which `test/curatorWaiting.test.ts` pins on
 * planted runs); each decision is checked as the review POST it sends to
 * its own run. No model, no web page. A test model is on only so the page
 * is the curator's full Ask step (with none it is 68s's picker).
 */

const FIRST_VISIT = 30_000;
const HOUR = 60 * 60_000;
/* Three hours ago: a sure pick is ticked for you only from the last day
 * (the times are masked in the snapshots). */
const T0 = Date.now() - 3 * HOUR;
const OLD = "01KB0000000000000000000001";
const NEW = "01KB0000000000000000000002";
const OLDER = "01KB0000000000000000000005";

async function axeClean(page: Page) {
  await page.mouse.move(0, 0);
  await expectNoViolations(page);
}

function call(
  id: string,
  job: string,
  fields: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    job,
    tool: "recipe_import",
    phrase: `Import ${id}`,
    input: {},
    held: {},
    state: "pending",
    ...fields,
  };
}

const SHEET = {
  call: call("call_1", OLD, {
    input: { url: "https://cozy.example/sheet-pan-shrimp" },
    held: {
      url: "https://cozy.example/sheet-pan-shrimp",
      name: "Sheet Pan Shrimp",
    },
  }),
  kind: "import",
  name: "Sheet Pan Shrimp",
  url: "https://cozy.example/sheet-pan-shrimp",
  site: "cozy.example",
  why: "One pan in twenty minutes, nothing like yours.",
  meets: ["quick"],
  tags: ["main", "seafood"],
};
const GARLIC = {
  call: call("call_2", OLD, {
    input: { url: "https://skinny.example/garlic-shrimp" },
    held: {
      url: "https://skinny.example/garlic-shrimp",
      name: "Garlic Shrimp",
      slug: "honey-garlic-shrimp",
    },
    taken: { slug: "honey-garlic-shrimp", name: "Honey Garlic Shrimp" },
    offerSlug: "honey-garlic-shrimp-skinny",
  }),
  kind: "import",
  name: "Garlic Shrimp",
  url: "https://skinny.example/garlic-shrimp",
  site: "skinny.example",
  meets: ["quick"],
  yours: {
    slug: "honey-garlic-shrimp",
    name: "Honey Garlic Shrimp",
    tags: ["seafood", "quick"],
    ingredients: ["1 lb shrimp", "3 tbsp honey", "4 cloves garlic"],
    site: "sallysbakingaddiction.com",
  },
};
const PLAN = {
  call: call("call_3", OLD, {
    tool: "group_create",
    phrase: "Create the plan “Dinners, Dec 14–16”",
    input: { group: { slug: "dinners-dec-14-16", name: "Dinners, Dec 14–16" } },
    held: { slug: "dinners-dec-14-16", name: "Dinners, Dec 14–16" },
  }),
  kind: "plan",
  name: "Dinners, Dec 14–16",
  plan: {
    items: [
      { slug: "gyudon", name: "Gyudon", label: "Mon" },
      { slug: "gyudon", name: "Gyudon", label: "Tue" },
      { slug: "pork-ragu", name: "Braised Pork Ragu", label: "Wed" },
    ],
  },
};
const STEW = {
  call: call("call_9", NEW, {
    input: { url: "https://veg.example/chickpea-stew" },
    held: { url: "https://veg.example/chickpea-stew", name: "Chickpea Stew" },
  }),
  kind: "import",
  name: "Lebanese Chickpea Stew",
  url: "https://veg.example/chickpea-stew",
  site: "veg.example",
};

/* Two days old (the PR's review): a sure pick left unticked, a tagging
 * that is never tickable, and a plan's older version. */
const OLDER_LINE = {
  key: `${OLDER}:0`,
  run: OLDER,
  job: OLDER,
  ask: "Shrimp tacos and tag my soups",
  at: T0 - 48 * HOUR,
  live: false,
  items: [
    {
      call: call("call_60", OLDER, {
        input: { url: "https://cozy.example/shrimp-tacos" },
        held: {
          url: "https://cozy.example/shrimp-tacos",
          name: "Shrimp Tacos",
        },
      }),
      kind: "import",
      name: "Shrimp Tacos",
      url: "https://cozy.example/shrimp-tacos",
      site: "cozy.example",
    },
    {
      call: call("call_61", OLDER, {
        tool: "term_assign",
        phrase: "Tag 3 recipes “soups”",
        input: { slug: "soups", add: ["a", "b", "c"] },
        held: { wouldAdd: ["a", "b", "c"] },
      }),
      kind: "tag",
      name: "Tag 3 recipes “soups”",
    },
    {
      call: call("call_62", OLDER, {
        tool: "group_create",
        phrase: "Create the plan “Weeknights”",
        input: { group: { slug: "weeknights", name: "Weeknights" } },
        held: { slug: "weeknights", name: "Weeknights" },
        supersededBy: { job: OLDER, call: "call_63" },
      }),
      kind: "plan",
      name: "Weeknights",
      older: true,
      plan: { items: [{ slug: "gyudon", name: "Gyudon", label: "Mon" }] },
    },
  ],
};

function waitingFixture(
  gone: ReadonlySet<string>,
  extra: (typeof OLDER_LINE)[] = [],
) {
  const keep = (items: { call: Record<string, unknown> }[]) =>
    items.filter((item) => !gone.has(item.call.id as string));
  const lines = [
    {
      key: `${NEW}:0`,
      run: NEW,
      job: NEW,
      ask: "3 vegetarian chickpea dinners I don't already have",
      at: T0 + 120_000,
      model: "Claude Sonnet 5",
      live: false,
      items: keep([STEW]),
    },
    {
      key: `${OLD}:1`,
      run: OLD,
      job: OLD,
      ask: "3 quick shrimp dinners I don't already have",
      part: { index: 1, of: 2 },
      at: T0,
      model: "Claude Sonnet 5",
      costUsd: 0.02,
      live: false,
      constraints: ["quick"],
      items: keep([SHEET, GARLIC]),
      close: [
        {
          url: "https://other.example/shrimp-scampi",
          name: "Shrimp Scampi",
          site: "other.example",
          like: { slug: "honey-garlic-shrimp", name: "Honey Garlic Shrimp" },
          anyway: {
            url: "https://other.example/shrimp-scampi",
            call: call("close:scampi", OLD, {
              input: { url: "https://other.example/shrimp-scampi" },
              held: {
                url: "https://other.example/shrimp-scampi",
                name: "Shrimp Scampi",
              },
              ...(gone.has("close:scampi") ? { state: "queued" } : {}),
            }),
            ...(gone.has("close:scampi")
              ? {}
              : {
                  offer: {
                    site: "other.example",
                    clash: false,
                    named: {
                      name: "Shrimp Scampi (other.example)",
                      slug: "shrimp-scampi-other-example",
                    },
                    plain: { name: "Shrimp Scampi", slug: "shrimp-scampi" },
                  },
                }),
          },
        },
      ],
    },
    {
      key: `${OLD}:2`,
      run: OLD,
      job: OLD,
      ask: "Plan dinners for Monday to Wednesday from my recipes",
      part: { index: 2, of: 2 },
      at: T0,
      live: false,
      items: keep([PLAN]),
    },
    ...extra.map((line) => ({ ...line, items: keep(line.items) })),
  ].filter((line) => line.items.length > 0);
  return {
    lines,
    pending: lines.reduce((sum, line) => sum + line.items.length, 0),
    working: [
      {
        run: "01KB0000000000000000000003",
        ask: "2 tofu dinners I don't already have",
        status: "running",
        at: T0 + 180_000,
        model: "Claude Sonnet 5",
      },
    ],
    done: [
      {
        run: OLD,
        ask: "3 quick shrimp dinners I don't already have",
        at: T0 + 60_000,
        item: {
          kind: "import",
          name: "Creamy Pesto Shrimp",
          call: call("call_0", OLD, {
            state: "applied",
            appliedSlug: "creamy-pesto-shrimp",
            auto: { by: "curator", reason: "preferred-source" },
            decidedAt: T0 + 60_000,
          }),
        },
      },
      {
        run: NEW,
        ask: "3 vegetarian chickpea dinners I don't already have",
        at: T0 + 30_000,
        item: {
          kind: "import",
          name: "Red Lentil Soup",
          call: call("call_8", NEW, {
            state: "failed",
            error: "the page answered 503",
            decidedAt: T0 + 30_000,
          }),
        },
      },
    ],
    scanned: 3,
    at: Date.now(),
  };
}

/**
 * The list stubbed; each review POST recorded and its calls gone after —
 * but a `refuse`d run's answered 409 and kept, and each answer `delay`ed.
 */
async function stubWaiting(
  page: Page,
  {
    extra = [],
    refuse,
    delay = 0,
  }: { extra?: (typeof OLDER_LINE)[]; refuse?: string; delay?: number } = {},
) {
  const gone = new Set<string>();
  const posts: { run: string; decisions: Record<string, unknown>[] }[] = [];
  await page.route(
    (url) => url.pathname === "/api/agent/waiting",
    (route: Route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(waitingFixture(gone, extra)),
      }),
  );
  await page.route(
    /\/api\/agent\/[0-9A-Z]{26}\/review$/,
    async (route: Route) => {
      if (route.request().method() !== "POST") return route.continue();
      const run = new URL(route.request().url()).pathname.split("/")[3];
      const body = route.request().postDataJSON() as {
        decisions: Record<string, unknown>[];
      };
      posts.push({ run, decisions: body.decisions });
      if (delay) await new Promise((done) => setTimeout(done, delay));
      if (run === refuse) {
        return route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "busy", message: "Its review is busy." },
          }),
        });
      }
      for (const decision of body.decisions) gone.add(decision.call as string);
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ calls: [], pending: 0, live: false }),
      });
    },
  );
  return { posts };
}

async function useModel(page: Page, on: boolean) {
  const response = await page.request.get(
    on
      ? `/settings/test-llm?url=${encodeURIComponent("http://127.0.0.1:9")}`
      : "/settings/test-llm",
  );
  expect(response.ok()).toBe(true);
}

async function open(page: Page) {
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
  /* 66c: "Waiting on you" is its own view; `/curator` opens on the ask. */
  await page.goto("/curator?show=waiting", { timeout: FIRST_VISIT });
  await expect(page.getByTestId("curator-waiting-row").first()).toBeVisible({
    timeout: FIRST_VISIT,
  });
}

const rows = (page: Page) => page.getByTestId("curator-waiting-row");
const row = (page: Page, id: string) =>
  page.locator(`[data-testid='curator-waiting-row'][data-call='${id}']`);
const walk = (page: Page) => page.getByTestId("curator-walk");

async function snapshotWaiting(page: Page, name: string) {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    document.documentElement.dataset.stickyChrome = "off";
  });
  await fixWidth(page, "[data-testid='curator-time']");
  await snapshotLocator(page.getByTestId("curator-main"), name, {
    mask: [page.getByTestId("curator-time")],
  });
  await page.evaluate(() => {
    delete document.documentElement.dataset.stickyChrome;
  });
}

test.describe("Curator: waiting on you (65e)", () => {
  test.beforeEach(async ({ page, resetData }) => {
    await resetData("one-recipe");
    await useModel(page, true);
  });

  test.afterEach(async ({ page }) => {
    await useModel(page, false);
  });

  test("B: every held change by its line, ticked where sure, the picked one in full, one bar", async ({
    page,
  }) => {
    const { posts } = await stubWaiting(page);
    await open(page);
    await expect(
      page.getByRole("heading", { level: 2, name: "Waiting on you" }),
    ).toBeVisible();
    const tabs = page.getByTestId("curator-waiting-tabs");
    await expect(tabs.getByRole("button", { pressed: true })).toHaveText(
      "Waiting 4",
    );
    await expect(tabs).toContainText("Working 1");
    await expect(tabs).toContainText("Done 2");

    /* Grouped by line: the newer run first, then the two-line ask's lines. */
    const lines = page.getByTestId("curator-waiting-line");
    await expect(lines).toHaveCount(3);
    await expect(lines.nth(1)).toContainText("line 1 of 2");
    await expect(lines.nth(1)).toContainText(
      "3 quick shrimp dinners I don't already have",
    );
    await expect(lines.nth(1)).toContainText("Wishes: quick");
    await expect(lines.nth(2)).toContainText("line 2 of 2");

    /* What is sure is ticked; a close call is not; a plan has no tick. */
    await expectHydrated(row(page, "call_1").getByRole("checkbox"));
    await expect(
      row(page, "call_1").getByRole("checkbox", {
        name: "Tick Sheet Pan Shrimp",
      }),
    ).toBeChecked();
    await expect(row(page, "call_9").getByRole("checkbox")).toBeChecked();
    await expect(row(page, "call_2").getByRole("checkbox")).toHaveCount(0);
    await expect(row(page, "call_2")).toContainText(
      "≈ like your Honey Garlic Shrimp",
    );
    await expect(row(page, "call_3").getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByTestId("curator-waiting-close")).toContainText(
      "Set aside, close to your Honey Garlic Shrimp: Shrimp Scampi (other.example), not counted.",
    );
    /* One press away; no clash, so the site's name is only offered. */
    const anyway = page.getByRole("button", {
      name: /^Import it anyway\W+Shrimp Scampi$/,
    });
    await expect(anyway).toBeEnabled();
    await expect(
      page.getByRole("checkbox", { name: /^Add the site's name/ }),
    ).not.toBeChecked();

    /* The pane: the first row, then the close call beside yours. */
    const pane = page.getByTestId("curator-waiting-pane");
    await expect(
      pane.getByRole("heading", { name: "Lebanese Chickpea Stew" }),
    ).toBeVisible();
    await row(page, "call_2")
      .getByRole("button", { name: /^Garlic Shrimp/ })
      .click();
    await expect(
      pane.getByRole("heading", { name: "Garlic Shrimp" }),
    ).toBeVisible();
    const compare = pane.getByTestId("waiting-compare");
    await expect(compare).toContainText("The pick");
    await expect(compare).toContainText("Yours");
    await expect(
      compare.getByRole("link", { name: "Honey Garlic Shrimp" }),
    ).toHaveAttribute("href", "/recipe/honey-garlic-shrimp");
    await expect(compare).toContainText(
      "1 lb shrimp, 3 tbsp honey, 4 cloves garlic",
    );
    await expect(pane).toContainText(
      "“honey-garlic-shrimp” is taken by your Honey Garlic Shrimp: it can be imported as “honey-garlic-shrimp-skinny”, or skipped.",
    );
    await expect(
      pane.getByRole("link", { name: /^Open its run/ }),
    ).toHaveAttribute("href", `/curator?run=${OLD}`);
    await axeClean(page);
    await snapshotWaiting(page, "curator-waiting.png");

    /* J moves the pick down, X ticks it; the bar says how many. */
    const bar = page.getByTestId("curator-waiting-bar");
    await expect(bar).toContainText("2 ticked");
    await row(page, "call_1")
      .getByRole("button", { name: /^Sheet Pan Shrimp/ })
      .focus();
    await page.keyboard.press("x");
    await expect(bar).toContainText("1 ticked");
    await page.keyboard.press("x");
    await expect(bar).toContainText("2 ticked");

    /* "Import as …" from the pane, to its own run, queued. */
    await row(page, "call_2")
      .getByRole("button", { name: /^Garlic Shrimp/ })
      .click();
    await pane
      .getByRole("button", {
        name: /^Import as honey-garlic-shrimp-skinny\W+Garlic Shrimp$/,
      })
      .click();
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0]).toEqual({
      run: OLD,
      decisions: [
        {
          call: "call_2",
          apply: true,
          suffix: true,
          slug: "honey-garlic-shrimp-skinny",
          queue: true,
        },
      ],
    });
    await expect(row(page, "call_2")).toHaveCount(0);

    /* The set-aside one, imported from the list. */
    await anyway.click();
    await expect.poll(() => posts.length).toBe(2);
    expect(posts[1]).toEqual({
      run: OLD,
      decisions: [
        {
          call: "close:scampi",
          apply: true,
          queue: true,
          siteName: false,
          slug: "shrimp-scampi",
        },
      ],
    });
    await expect(page.getByTestId("import-anyway-state")).toContainText(
      "Queued.",
    );

    /* One bar: Import 2 — one POST per run, each queued. */
    await bar.getByRole("button", { name: "Import 2" }).click();
    await expect.poll(() => posts.length).toBe(4);
    expect(posts.slice(2)).toEqual(
      expect.arrayContaining([
        { run: NEW, decisions: [{ call: "call_9", apply: true, queue: true }] },
        { run: OLD, decisions: [{ call: "call_1", apply: true, queue: true }] },
      ]),
    );
    await expect(rows(page)).toHaveCount(1);
    await expect(tabs.getByRole("button", { pressed: true })).toHaveText(
      "Waiting 1",
    );

    /* The plan: its name first (57c), then saved. */
    await expect(
      pane.getByRole("heading", { name: "Dinners, Dec 14–16" }),
    ).toBeVisible();
    await expect(pane.getByTestId("waiting-plan")).toContainText("Wed");
    await pane
      .getByRole("button", { name: "Save plan Dinners, Dec 14–16" })
      .click();
    const name = pane.getByRole("textbox");
    await expect(name).toHaveValue("Dinners, Dec 14–16");
    await name.fill("Weeknights");
    await name.press("Enter");
    await expect.poll(() => posts.length).toBe(5);
    expect(posts[4]).toEqual({
      run: OLD,
      decisions: [{ call: "call_3", apply: true, name: "Weeknights" }],
    });
    await expect(page.getByTestId("curator-waiting-empty")).toBeVisible();

    /* Working and Done: a run to watch; today's decisions, a failed import's Retry. */
    await tabs.getByRole("button", { name: "Working 1" }).click();
    await expect(page.getByTestId("curator-working")).toContainText(
      "2 tofu dinners I don't already have",
    );
    await tabs.getByRole("button", { name: "Done 2" }).click();
    const done = page.getByTestId("curator-done-row");
    await expect(done.nth(0)).toContainText("Creamy Pesto Shrimp");
    await expect(done.nth(1)).toContainText("Failed: the page answered 503");
    await done
      .nth(1)
      .getByRole("button", { name: "Retry importing Red Lentil Soup" })
      .click();
    await expect.poll(() => posts.length).toBe(6);
    expect(posts[5]).toEqual({
      run: NEW,
      decisions: [{ call: "call_8", apply: true, retry: true, queue: true }],
    });
    await axeClean(page);
  });

  test("review fixes: a double click sends once, a tagging is never ticked, a day-old pick starts unticked, a refused run is named", async ({
    page,
  }) => {
    const { posts } = await stubWaiting(page, {
      extra: [OLDER_LINE],
      refuse: OLDER,
      delay: 1_000,
    });
    await open(page);
    const tabs = page.getByTestId("curator-waiting-tabs");
    await expect(tabs.getByRole("button", { pressed: true })).toHaveText(
      "Waiting 7",
    );

    /* Two days old: tickable, not ticked for you. */
    const tacos = row(page, "call_60").getByRole("checkbox", {
      name: "Tick Shrimp Tacos",
    });
    await expectHydrated(tacos);
    await expect(tacos).not.toBeChecked();
    /* A tagging: no tick, read in its run, never saved whole from here. */
    await expect(row(page, "call_61").getByRole("checkbox")).toHaveCount(0);
    await expect(row(page, "call_61")).toContainText("review in its run");
    /* A plan's older version: marked, no tick. */
    await expect(row(page, "call_62").getByRole("checkbox")).toHaveCount(0);
    await expect(row(page, "call_62")).toContainText("older version");
    const pane = page.getByTestId("curator-waiting-pane");
    await row(page, "call_61")
      .getByRole("button", { name: /^Tag 3 recipes/ })
      .click();
    await expect(
      pane.getByRole("link", { name: /^Review in its run/ }),
    ).toHaveAttribute("href", `/curator?run=${OLDER}`);
    await expect(pane.getByRole("button", { name: /^Save/ })).toHaveCount(0);
    await row(page, "call_62")
      .getByRole("button", { name: /^Weeknights/ })
      .click();
    await expect(pane).toContainText("An older version of a plan");
    await expect(pane.getByTestId("waiting-older")).toBeVisible();

    /* A double click on the pane's Import sends that one, once: the card
     * stays, disabled, until the read that drops it. */
    await row(page, "call_1")
      .getByRole("button", { name: /^Sheet Pan Shrimp/ })
      .click();
    const importSheet = pane.getByRole("button", {
      name: "Import Sheet Pan Shrimp",
    });
    await importSheet.dblclick();
    await expect(
      pane.getByRole("heading", { name: "Sheet Pan Shrimp" }),
    ).toBeVisible();
    await expect(importSheet).toBeDisabled();
    await expect(row(page, "call_1")).toHaveCount(0);
    await expect(
      pane.getByRole("heading", { name: "Sheet Pan Shrimp" }),
    ).toHaveCount(0);
    expect(posts).toEqual([
      { run: OLD, decisions: [{ call: "call_1", apply: true, queue: true }] },
    ]);

    /* X ticks the row whose checkbox has focus, not the picked one. */
    const bar = page.getByTestId("curator-waiting-bar");
    await expect(bar).toContainText("1 ticked");
    await tacos.focus();
    await page.keyboard.press("x");
    await expect(tacos).toBeChecked();
    await expect(row(page, "call_9").getByRole("checkbox")).toBeChecked();
    await expect(bar).toContainText("2 ticked");

    /* A bulk Import with one run refusing: the other run's still goes, the
     * refused one is named and its row stays. */
    await bar.getByRole("button", { name: "Import 2" }).click();
    await expect.poll(() => posts.length).toBe(3);
    expect(posts.slice(1)).toEqual(
      expect.arrayContaining([
        { run: NEW, decisions: [{ call: "call_9", apply: true, queue: true }] },
        {
          run: OLDER,
          decisions: [{ call: "call_60", apply: true, queue: true }],
        },
      ]),
    );
    await expect(bar.getByRole("alert")).toHaveText(
      "Not sent for “Shrimp tacos and tag my soups”: Its review is busy.",
    );
    await expect(row(page, "call_9")).toHaveCount(0);
    await expect(row(page, "call_60")).toHaveCount(1);
    await axeClean(page);
  });

  test("C: one at a time over the list — the backlog oldest first, Later, keys, and back", async ({
    page,
  }) => {
    const { posts } = await stubWaiting(page);
    await open(page);
    const start = page.getByRole("button", { name: /^One at a time/ });
    await expectHydrated(start);
    await start.click();
    const dialog = walk(page);
    await expect(dialog).toBeVisible();
    const status = page.getByTestId("curator-walk-status");
    /* Oldest first: the two-day-old shrimp line before the newer stew. */
    await expect(status).toHaveText("Decision 1 of 4");
    await expect(
      dialog.getByRole("heading", { level: 2, name: "Sheet Pan Shrimp" }),
    ).toBeFocused();
    await expect(dialog).toContainText("One pan in twenty minutes");
    await expect(dialog).toContainText(
      "tags from your ask's words: main, seafood",
    );
    await axeClean(page);

    /* L: later, still held. */
    await page.keyboard.press("l");
    await expect(status).toHaveText("Decision 1 of 3 · 1 for later");
    await expect(
      dialog.getByRole("heading", { level: 2, name: "Garlic Shrimp" }),
    ).toBeFocused();
    /* A close call has no plain Import: I does nothing, S skips it. */
    await page.keyboard.press("i");
    await page.keyboard.press("s");
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0]).toEqual({
      run: OLD,
      decisions: [{ call: "call_2", apply: false }],
    });
    await expect(
      dialog.getByRole("heading", { level: 2, name: "Dinners, Dec 14–16" }),
    ).toBeFocused();
    await dialog
      .getByRole("button", { name: "Later: Dinners, Dec 14–16" })
      .click();
    await expect(
      dialog.getByRole("heading", { level: 2, name: "Lebanese Chickpea Stew" }),
    ).toBeFocused();
    await page.keyboard.press("i");
    await expect.poll(() => posts.length).toBe(2);
    expect(posts[1]).toEqual({
      run: NEW,
      decisions: [{ call: "call_9", apply: true, queue: true }],
    });

    /* Only the later ones left: go round again. */
    await expect(page.getByTestId("curator-walk-done")).toContainText(
      "Only the later ones left",
    );
    await expect(page.getByTestId("curator-walk-done")).toContainText(
      "1 taken, 1 skipped, 2 left for later.",
    );
    await dialog
      .getByRole("button", { name: "Go through the later ones" })
      .click();
    await expect(status).toHaveText("Decision 1 of 2");

    /* By run: the list's own order (newest run first). */
    await dialog.getByRole("button", { name: "By run" }).click();
    await expect(
      dialog.getByRole("heading", { level: 2, name: "Sheet Pan Shrimp" }),
    ).toBeVisible();

    /* Escape: back to the list, which kept its place. */
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(start).toBeFocused();
    await expect(rows(page)).toHaveCount(2);

    /* 71h: another visit remembers them: marked in the list, and the walk
     * starts with only the later ones left. Opening one shows it. */
    await page.reload();
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByText("for later", { exact: true })).toHaveCount(2);
    await expectHydrated(start);
    await start.click();
    await expect(page.getByTestId("curator-walk-done")).toContainText(
      "Only the later ones left",
    );
    await axeClean(page);
    await dialog
      .getByRole("button", { name: "Go through the later ones" })
      .click();
    await expect(status).toHaveText("Decision 1 of 2");
  });

  test("a phone: the grouped list, no sideways scroll, a row opens one at a time as a modal", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { posts } = await stubWaiting(page);
    await open(page);
    const overflow = () =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
    expect(await overflow()).toBeLessThanOrEqual(0);
    /* No pane at this width. */
    await expect(page.getByTestId("curator-waiting-pane")).toHaveCount(0);
    for (const control of await page
      .getByTestId("curator-waiting")
      .getByRole("button")
      .all()) {
      const box = await control.boundingBox();
      if (box) expect(box.height).toBeGreaterThanOrEqual(24);
    }
    /* The pinned tab bar covers what straddles it (41f's Tf2): release
     * the chrome for the sweep. */
    await page.evaluate(() => {
      document.documentElement.dataset.stickyChrome = "off";
    });
    await axeClean(page);
    await snapshotWaiting(page, "curator-waiting-phone.png");

    /* A row opens the walk at it, full screen, the list behind. */
    const name = row(page, "call_2").getByRole("button", {
      name: /^Garlic Shrimp/,
    });
    await expectHydrated(name);
    await name.click();
    const dialog = walk(page);
    await expect(
      dialog.getByRole("heading", { level: 2, name: "Garlic Shrimp" }),
    ).toBeVisible();
    /* Measured once its zoom-in has settled. */
    await expect
      .poll(async () => (await dialog.boundingBox())?.width ?? 0)
      .toBeGreaterThanOrEqual(389);
    expect(await overflow()).toBeLessThanOrEqual(0);
    /* The thumb zone is on screen. */
    const skip = dialog.getByRole("button", { name: "Skip Garlic Shrimp" });
    await expect(skip).toBeInViewport();
    await axeClean(page);
    await skip.click();
    await expect.poll(() => posts.length).toBe(1);
    await dialog
      .getByRole("button", { name: "Back to the list" })
      .first()
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(row(page, "call_2")).toHaveCount(0);
    await page.evaluate(() => {
      delete document.documentElement.dataset.stickyChrome;
    });
  });
});
