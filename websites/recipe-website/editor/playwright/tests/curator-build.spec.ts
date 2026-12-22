import type { APIRequestContext, Route } from "@playwright/test";
import { test, expect, type Page } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectMode, expectNoViolations } from "../support/a11y";
import { snapshotLocator, snapshotPage } from "../support/visual";

/*
 * 66e: the Suggestions builder (66b's `/suggest`) in `/curator`'s Ask step
 * (Roger: "seamlessly linking the two"). Pressing Plan meals, Find new
 * recipes online or What's on hand opens "Build it" under the ask box; its
 * choices write the box, which stays the person's (paused when typed
 * over). Start sends the choices with the ask (`built`), and a finished
 * plan or online run built that way offers "Change and run again", which
 * sets them back and runs nothing. `/suggest` redirects here. Tonight's
 * ideas stand in for the examples while the box is empty.
 *
 * A test model is on only so the page exists — no model is asked
 * anything: Start's POST and the run it opens are answered by the spec.
 */

const FIRST_VISIT = 30_000;

async function useModel(page: Page, on: boolean) {
  const response = await page.request.get(
    on
      ? `/settings/test-llm?url=${encodeURIComponent("http://127.0.0.1:9")}`
      : "/settings/test-llm",
  );
  expect(response.ok()).toBe(true);
}

/** One quick Korean main: Tonight's quick dinner, whatever the day. */
async function withQuickDinner(
  request: APIRequestContext,
  token: string,
): Promise<void> {
  const headers = { authorization: `Bearer ${token}` };
  for (const data of [
    { label: "Course" },
    { label: "Mains", slug: "main", parent: "course" },
    { label: "Cuisine" },
    { label: "Korean", parent: "cuisine" },
  ]) {
    const created = await request.post("/api/taxonomies/tag", {
      headers,
      data,
    });
    expect(created.status(), JSON.stringify(data)).toBe(201);
  }
  const created = await request.post("/api/recipes", {
    headers,
    data: {
      name: "Weeknight Stir Fry",
      slug: "stir-fry",
      tags: ["main", "quick", "korean"],
      totalTime: 20,
    },
  });
  expect(created.status()).toBe(201);
}

async function openCurator(page: Page, path = "/curator") {
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
  await page.goto(path, { timeout: FIRST_VISIT });
  await expectHydrated(askBox(page));
}

const askBox = (page: Page) =>
  page.getByLabel("What should the curator do?", { exact: true });
const chip = (page: Page, intent: string) =>
  page.getByTestId("curator-intents").locator(`[data-intent="${intent}"]`);
const panel = (page: Page) => page.getByTestId("curator-build");
const ideas = (page: Page) => page.getByTestId("curator-ideas");
/** Plan meals' two choices: the whole label is the target. */
const planChoice = (page: Page, name: string) =>
  page
    .getByTestId("curator-build-plan")
    .locator("label")
    .filter({ has: page.getByText(name, { exact: true }) });

/**
 * Axe with the pointer off the page: a chip just pressed keeps its hover
 * colour under it. (`expectNoViolations` waits for transitions: 66t2.)
 */
async function settledAxe(page: Page) {
  await page.mouse.move(0, 0);
  await expectNoViolations(page);
}

/** Add a wish through the chips' own form (58d's, shared since 66e). */
async function addWish(page: Page, text: string) {
  await panel(page).getByRole("button", { name: "Add a wish" }).click();
  await panel(page).getByLabel("New wish").fill(text);
  await panel(page).getByLabel("New wish").press("Enter");
}

/* ------------------------------------------------------------------ */
/* A run built in the panel, answered by the spec                       */
/* ------------------------------------------------------------------ */

const T0 = Date.parse("2026-12-18T18:00:00.000Z");
const iso = (offset: number) => new Date(T0 + offset * 1000).toISOString();
const USAGE = {
  inputTokens: 900,
  outputTokens: 40,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  webSearchRequests: 0,
  webFetchRequests: 0,
};

/** A finished run's view: its ask, intent and (66e) the panel's choices. */
function finishedRun(
  id: string,
  prompt: string,
  intent: string,
  built?: Record<string, unknown>,
) {
  const choice = { id: intent, by: "asked" };
  const records = [
    {
      t: iso(0),
      type: "start",
      job: id,
      model: "qwen3.5:9b",
      api: "ollama",
      tools: ["recipe_search"],
      hold: true,
      intent: choice,
    },
    {
      t: iso(0),
      type: "message",
      job: id,
      message: { role: "user", text: prompt },
    },
    {
      t: iso(20),
      type: "message",
      job: id,
      message: { role: "assistant", text: "Nothing held.", toolCalls: [] },
    },
    {
      t: iso(20),
      type: "end",
      job: id,
      stop: "done",
      usage: USAGE,
      model: "qwen3.5:9b",
      api: "ollama",
      turns: 1,
      toolCalls: 0,
      trimmed: 0,
      durationMs: 20_000,
    },
  ];
  return {
    job: id,
    meta: {
      id,
      kind: "agent",
      label: `ask: ${prompt}`,
      status: "done",
      tier: "interactive",
      resources: [],
      pid: 1,
      host: "test",
      pidns: null,
      nonce: "n",
      queuedAt: T0,
      startedAt: T0,
      endedAt: T0 + 20_000,
      spec: {
        kind: "agent",
        prompt,
        hold: true,
        intent,
        ...(built ? { built } : {}),
      },
      result: {
        text: "Nothing held.",
        stopReason: "done",
        usage: USAGE,
        turns: 1,
        toolCalls: 0,
        trimmed: 0,
        durationMs: 20_000,
        model: "qwen3.5:9b",
        api: "ollama",
        intent: choice,
      },
    },
    lines: [],
    next: 0,
    live: false,
    transcript: records,
    transcriptNext: records.length,
  };
}

/** Answer the page's reads of run `id` (the view, its review, its changes). */
async function stubRun(page: Page, view: ReturnType<typeof finishedRun>) {
  await page.route(
    new RegExp(`/api/agent/${view.job}(/[a-z]+)?(\\?.*)?$`),
    async (route: Route) => {
      const tail =
        new URL(route.request().url()).pathname.split(
          `/api/agent/${view.job}`,
        )[1] ?? "";
      if (tail === "/review") {
        await route.fulfill({ json: { calls: [], pending: 0, live: false } });
        return;
      }
      if (tail !== "") {
        await route.fulfill({
          status: 404,
          json: { error: { message: "none" } },
        });
        return;
      }
      await route.fulfill({ json: view });
    },
  );
}

test.describe("The curator's Build it panel (66e)", () => {
  test.beforeEach(async ({ page, request, resetData, createApiToken }) => {
    await resetData("one-recipe");
    await withQuickDinner(request, await createApiToken());
    await useModel(page, true);
  });

  test.afterEach(async ({ page }) => {
    await useModel(page, false);
  });

  test("/suggest redirects to the builder: signed in, with a model", async ({
    page,
  }) => {
    /* A guest signs in first, the builder's query kept. */
    await page.goto("/suggest");
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/");
    await signIn(page);
    await page.goto("/suggest", { timeout: FIRST_VISIT });
    await expect(page).toHaveURL(/\/curator\?build=plan$/);
    await expectHydrated(askBox(page));
    await expect(panel(page)).toBeVisible();
    await expect(panel(page)).toContainText("Build it · Plan meals");
    await expect(askBox(page)).toHaveValue("Plan 5 dinners this week for 1");
    await expect(chip(page, "plan")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("curator-run")).toHaveCount(0);

    /* The footer's Suggestions link opens the builder. */
    const suggestions = page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Suggestions" });
    await expect(suggestions).toHaveAttribute("href", "/curator?build=plan");
    /* The panel opening is said, politely. */
    await expect(page.getByTestId("curator-build-said")).toHaveText(
      "Build it: Plan meals, under the box.",
    );
    /* × takes `?build=` off the address, so the link (the same address)
     * opens the panel again — on the choices it had, writing the box. */
    await panel(page).getByRole("button", { name: "More people" }).click();
    await panel(page).getByRole("button", { name: "Close Build it" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/curator$/);
    await expect(page.getByTestId("curator-build-said")).toHaveText("");
    await suggestions.click();
    await expect(page).toHaveURL(/\/curator\?build=plan$/);
    await expect(panel(page)).toBeVisible();
    await expect(panel(page)).not.toHaveAttribute("data-paused", "true");
    await expect(askBox(page)).toHaveValue("Plan 5 dinners this week for 2");
    await expect(
      page.getByTestId("curator-build-people").locator("output"),
    ).toHaveText("2");

    /* The hand-off's params come along as they are (66a's rule kept), and
     * a handed ask is not put under Plan meals: no `build=plan` added. */
    await page.goto(
      `/suggest?prompt=${encodeURIComponent("tag my soups as winter")}&intent=organize`,
    );
    await expect(page).toHaveURL(/\/curator\?prompt=[^&]+&intent=organize$/);
    await expectHydrated(askBox(page));
    await expect(askBox(page)).toHaveValue("tag my soups as winter");
    await expect(chip(page, "organize")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(panel(page)).toHaveCount(0);
    /* Nor by a `?build=` beside an ask of a kind the panel doesn't build. */
    await page.goto(
      `/curator?build=plan&prompt=${encodeURIComponent("tag my soups as winter")}&intent=organize`,
    );
    await expectHydrated(askBox(page));
    await expect(chip(page, "organize")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(panel(page)).toHaveCount(0);
    /* Beside a plan's ask it opens paused over it: it never overwrites it. */
    await page.goto(
      `/curator?build=plan&prompt=${encodeURIComponent("plan my week")}&intent=plan`,
    );
    await expectHydrated(askBox(page));
    await expect(askBox(page)).toHaveValue("plan my week");
    await expect(panel(page)).toHaveAttribute("data-paused", "true");

    /* Without a model (68s, f02), `/suggest` lands on the no-AI picker:
     * the panel's week of dinners, with no ask box. */
    await useModel(page, false);
    const response = await page.goto("/suggest");
    expect(response?.status()).toBe(200);
    await expect(page.getByTestId("curator-picker")).toBeVisible();
    await expect(askBox(page)).toHaveCount(0);
  });

  test("a kind opens the builder, and building fills the box", async ({
    page,
  }) => {
    await openCurator(page);

    /* An empty box: Tonight's ideas, not the old examples. */
    await expect(panel(page)).toHaveCount(0);
    await expect(ideas(page)).toBeVisible();
    await expect(page.getByTestId("curator-ideas-quick")).toContainText(
      "Weeknight Stir Fry",
    );
    await expect(page.getByTestId("curator-ideas-make")).toHaveAttribute(
      "href",
      "/make",
    );
    await expect(page.getByText("Or start from an example:")).toHaveCount(0);

    /* Plan meals: a week of dinners, for My days' one person. */
    await chip(page, "plan").click();
    await expect(panel(page)).toContainText("Build it · Plan meals");
    await expect(askBox(page)).toHaveValue("Plan 5 dinners this week for 1");
    await expect(ideas(page)).toHaveCount(0);
    await panel(page).getByRole("button", { name: "More people" }).click();
    await panel(page).getByRole("button", { name: "Fewer dinners" }).click();
    await panel(page).getByRole("button", { name: "fish twice" }).click();
    await expect(askBox(page)).toHaveValue(
      "Plan 4 dinners this week for 2, fish twice",
    );
    await planChoice(page, "Whole days").click();
    await expect(askBox(page)).toHaveValue("Plan 5 days for 2, fish twice");
    await expect(chip(page, "plan")).toHaveAttribute("aria-pressed", "true");

    /* Find new recipes online: a few new dishes, wishes as 58d's chips. */
    await chip(page, "online").click();
    await expect(panel(page)).toContainText("Build it · A few new dishes");
    await expect(askBox(page)).toHaveValue(
      "Find 3 new recipes I don't already have",
    );
    await panel(page).getByLabel("Weeknight").check();
    await addWish(page, "white beans");
    await addWish(page, "smoked paprika");
    /* Added as musts; the toggle makes one nice to have. */
    const paprika = panel(page).getByRole("button", {
      name: "Must: smoked paprika",
    });
    await expect(paprika).toHaveAttribute("aria-pressed", "true");
    await paprika.click();
    await expect(paprika).toHaveAttribute("aria-pressed", "false");
    await expect(askBox(page)).toHaveValue(
      "Find 3 new weeknight recipes I don't already have, made with white beans, maybe with smoked paprika",
    );
    await expect(chip(page, "online")).toHaveAttribute("aria-pressed", "true");
    /* A must the curator won't hold says so, and goes when removed. */
    await addWish(page, "a sauce that's creamy");
    const nice = panel(page).getByTestId("curator-build-wish-nice");
    await expect(nice).toHaveCount(1);
    await expect(nice).toContainText("read as nice to have");
    await panel(page)
      .getByRole("button", { name: "Remove “a sauce that's creamy”" })
      .click();
    await expect(nice).toHaveCount(0);

    /* Typed over: the choices pause, until taken up again. */
    await askBox(page).fill("Find 2 bean soups I don't already have");
    await expect(panel(page)).toHaveAttribute("data-paused", "true");
    await panel(page).getByLabel("Weeknight").uncheck();
    await expect(askBox(page)).toHaveValue(
      "Find 2 bean soups I don't already have",
    );
    await expect(page.getByTestId("curator-build-pause")).toContainText(
      "The choices are paused",
    );
    await panel(page)
      .getByRole("button", { name: "Use my choices again" })
      .click();
    await expect(askBox(page)).toHaveValue(
      "Find 3 new recipes I don't already have, made with white beans, maybe with smoked paprika",
    );
    await panel(page).getByRole("button", { name: "Back to my text" }).click();
    await expect(askBox(page)).toHaveValue(
      "Find 2 bean soups I don't already have",
    );
    await panel(page)
      .getByRole("button", { name: "Use my choices again" })
      .click();

    /* What's on hand: Tonight; from my recipes presses Search my recipes. */
    await chip(page, "pantry").click();
    await expect(panel(page)).toContainText("Build it · Tonight");
    await expect(askBox(page)).toHaveValue(
      "What can I make for dinner tonight?",
    );
    await panel(page).getByLabel("Use what I have").uncheck();
    await expect(askBox(page)).toHaveValue(
      "Which of my recipes would work for dinner tonight?",
    );
    await expect(chip(page, "mine")).toHaveAttribute("aria-pressed", "true");

    /* Another kind closes the panel and keeps the words. */
    await chip(page, "organize").click();
    await expect(panel(page)).toHaveCount(0);
    await expect(askBox(page)).toHaveValue(
      "Which of my recipes would work for dinner tonight?",
    );

    /* Pressed again, Plan meals opens on the choices it had (whole days,
     * for 2, fish twice) — not the defaults — and they write the box,
     * which said their ask: not paused. */
    await chip(page, "plan").click();
    await expect(panel(page)).toContainText("Build it · Plan meals");
    await expect(panel(page)).not.toHaveAttribute("data-paused", "true");
    await expect(askBox(page)).toHaveValue("Plan 5 days for 2, fish twice");
    /* × keeps them as well. */
    await panel(page).getByRole("button", { name: "Close Build it" }).click();
    await expect(panel(page)).toHaveCount(0);
    await chip(page, "plan").click();
    await expect(panel(page)).not.toHaveAttribute("data-paused", "true");
    await expect(askBox(page)).toHaveValue("Plan 5 days for 2, fish twice");
    await expect(
      panel(page).getByRole("button", { name: "fish twice" }),
    ).toHaveAttribute("aria-pressed", "true");
    /* "Use my choices again" puts back these choices, never defaults. */
    await askBox(page).fill("my own words");
    await panel(page)
      .getByRole("button", { name: "Use my choices again" })
      .click();
    await expect(askBox(page)).toHaveValue("Plan 5 days for 2, fish twice");
    await chip(page, "organize").click();

    /* Tonight's ideas only while the box is empty (and nothing picked). */
    await page.getByRole("button", { name: "Use the guess" }).click();
    await askBox(page).fill("");
    await expect(ideas(page)).toBeVisible();
    await askBox(page).fill("soup");
    await expect(ideas(page)).toHaveCount(0);
  });

  test("Start runs with the right intent and its choices; Change and run again sets them back and runs nothing", async ({
    page,
  }) => {
    const RUN = "01JD66E0BU1LT000000000000A";
    const PLAIN = "01JD66E0PLA1N000000000000B";
    const posted: Record<string, unknown>[] = [];
    await page.route(
      (url) => url.pathname === "/api/agent",
      async (route) => {
        if (route.request().method() !== "POST") {
          await route.fallback();
          return;
        }
        posted.push(route.request().postDataJSON() as Record<string, unknown>);
        await route.fulfill({
          status: 202,
          json: { job: RUN, status: "running", intent: "plan" },
        });
      },
    );
    const built = {
      what: "week",
      count: 4,
      people: 2,
      onHand: true,
      weeknight: false,
      wishes: [],
      kinds: ["fish twice"],
    };
    const prompt = "Plan 4 dinners this week for 2, fish twice";
    await stubRun(page, finishedRun(RUN, prompt, "plan", built));
    await stubRun(page, finishedRun(PLAIN, "Plan 3 dinners for 2", "plan"));

    await openCurator(page);
    await chip(page, "plan").click();
    await panel(page).getByRole("button", { name: "More people" }).click();
    await panel(page).getByRole("button", { name: "Fewer dinners" }).click();
    await panel(page).getByRole("button", { name: "fish twice" }).click();
    await expect(askBox(page)).toHaveValue(prompt);
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await page.waitForURL(new RegExp(`run=${RUN}`), { timeout: FIRST_VISIT });
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ prompt, intent: "plan", hold: true });
    /* The panel's own choices, as the run keeps them (no words parsed). */
    expect(posted[0].built).toEqual(built);

    /* The finished run offers to change its choices. */
    const again = page.getByRole("button", { name: "Change and run again" });
    await expect(again).toBeVisible({ timeout: FIRST_VISIT });
    await again.click();
    await expect(page).toHaveURL(/\/curator$/);
    await expect(askBox(page)).toHaveValue(prompt);
    await expect(askBox(page)).toBeFocused();
    await expect(panel(page)).toContainText("Build it · Plan meals");
    await expect(panel(page)).not.toHaveAttribute("data-paused", "true");
    await expect(
      page.getByTestId("curator-build-count").locator("output"),
    ).toHaveText("4");
    await expect(
      page.getByTestId("curator-build-people").locator("output"),
    ).toHaveText("2");
    await expect(
      panel(page).getByRole("button", { name: "fish twice" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      planChoice(page, "A week of dinners").locator("input"),
    ).toBeChecked();
    await expect(chip(page, "plan")).toHaveAttribute("aria-pressed", "true");
    /* Nothing ran: no second POST, no run open. */
    await expect(page.getByTestId("curator-run")).toHaveCount(0);
    expect(posted).toHaveLength(1);

    /* Typed over, Start sends the words without the choices. */
    await askBox(page).fill("Plan 3 dinners for 2, no fish");
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await expect.poll(() => posted.length).toBe(2);
    expect(posted[1]).not.toHaveProperty("built");
    expect(posted[1]).toMatchObject({ intent: "plan" });

    /* A run that wasn't built in the panel has no button. */
    await page.goto(`/curator?run=${PLAIN}`);
    await expect(page.getByTestId("curator-next")).toBeVisible({
      timeout: FIRST_VISIT,
    });
    await expect(page.getByTestId("curator-rebuild")).toHaveCount(0);
  });

  test("Change and run again sets back an online search's wishes and weeknight, and whole days", async ({
    page,
  }) => {
    const ONLINE = "01JD66E0N11NE000000000000C";
    const DAYS = "01JD66E0DAYS0000000000000D";
    const online = {
      what: "dishes",
      count: 4,
      people: 1,
      onHand: false,
      weeknight: true,
      wishes: [
        { text: "white beans", must: true },
        { text: "smoked paprika", must: false },
      ],
      kinds: [],
    };
    const onlineAsk =
      "Find 4 new weeknight recipes I don't already have, made with white beans, maybe with smoked paprika";
    const days = {
      what: "days",
      count: 3,
      people: 2,
      onHand: false,
      weeknight: false,
      wishes: [],
      kinds: ["lots of greens"],
    };
    const daysAsk = "Plan 3 days for 2, lots of greens";
    await stubRun(page, finishedRun(ONLINE, onlineAsk, "online", online));
    await stubRun(page, finishedRun(DAYS, daysAsk, "plan", days));
    let posts = 0;
    await page.route(
      (url) => url.pathname === "/api/agent",
      async (route) => {
        if (route.request().method() === "POST") posts += 1;
        await route.fallback();
      },
    );

    await page.goto("/");
    await signIn(page);
    await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
    await page.goto(`/curator?run=${ONLINE}`, { timeout: FIRST_VISIT });
    const again = page.getByRole("button", { name: "Change and run again" });
    await expectHydrated(again, { timeout: FIRST_VISIT });
    await again.click();
    await expect(page).toHaveURL(/\/curator$/);
    await expect(askBox(page)).toHaveValue(onlineAsk);
    await expect(panel(page)).toContainText("Build it · A few new dishes");
    await expect(panel(page)).not.toHaveAttribute("data-paused", "true");
    await expect(chip(page, "online")).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByTestId("curator-build-count").locator("output"),
    ).toHaveText("4");
    await expect(panel(page).getByLabel("Weeknight")).toBeChecked();
    await expect(
      panel(page).getByRole("button", { name: "Must: white beans" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      panel(page).getByRole("button", { name: "Must: smoked paprika" }),
    ).toHaveAttribute("aria-pressed", "false");

    await page.goto(`/curator?run=${DAYS}`);
    await expectHydrated(again, { timeout: FIRST_VISIT });
    await again.click();
    await expect(page).toHaveURL(/\/curator$/);
    await expect(askBox(page)).toHaveValue(daysAsk);
    await expect(panel(page)).toContainText("Build it · Plan meals");
    await expect(planChoice(page, "Whole days").locator("input")).toBeChecked();
    await expect(
      page.getByTestId("curator-build-count").locator("output"),
    ).toHaveText("3");
    await expect(
      page.getByTestId("curator-build-people").locator("output"),
    ).toHaveText("2");
    await expect(
      panel(page).getByRole("button", { name: "lots of greens" }),
    ).toHaveAttribute("aria-pressed", "true");
    /* Nothing ran. */
    await expect(page.getByTestId("curator-run")).toHaveCount(0);
    expect(posts).toBe(0);
  });

  for (const mode of ["light", "dark"] as const) {
    test(`has no WCAG2AA violations in ${mode} mode`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await openCurator(page);
      await expectMode(page, mode);
      await settledAxe(page);
      await chip(page, "plan").click();
      await panel(page).getByRole("button", { name: "fish twice" }).click();
      await settledAxe(page);
      await chip(page, "online").click();
      await addWish(page, "kale");
      await askBox(page).fill("kale soups");
      await expect(panel(page)).toHaveAttribute("data-paused", "true");
      await settledAxe(page);
    });
  }

  test("the Ask step with the panel", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openCurator(page, "/curator?build=plan");
    await panel(page).getByRole("button", { name: "fish twice" }).click();
    await snapshotLocator(
      page.getByTestId("curator-main"),
      "curator-build.png",
    );
  });
});

test.describe("The curator's Build it panel @mobile", () => {
  test.beforeEach(async ({ page, request, resetData, createApiToken }) => {
    await resetData("one-recipe");
    await withQuickDinner(request, await createApiToken());
    await useModel(page, true);
  });

  test.afterEach(async ({ page }) => {
    await useModel(page, false);
  });

  test("fits the phone, thumb-sized", async ({ page }) => {
    await openCurator(page);
    await expect(ideas(page)).toBeVisible();
    await chip(page, "plan").click();
    await planChoice(page, "Whole days").click();
    await expect(askBox(page)).toHaveValue("Plan 5 days for 1");
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    /* The panel sits under the box, before Start. */
    const box = await askBox(page).boundingBox();
    const built = await panel(page).boundingBox();
    const start = await page
      .getByRole("button", { name: "Start", exact: true })
      .boundingBox();
    expect(box && built && start && box.y < built.y && built.y < start.y).toBe(
      true,
    );
    for (const target of [
      planChoice(page, "A week of dinners"),
      panel(page).getByRole("button", { name: "More people" }),
      panel(page).getByRole("button", { name: "lots of greens" }),
      panel(page).getByRole("button", { name: "Close Build it" }),
    ]) {
      const rect = await target.boundingBox();
      expect(rect?.height).toBeGreaterThanOrEqual(44);
    }
    await panel(page).getByRole("button", { name: "lots of greens" }).click();
    await expect(askBox(page)).toHaveValue("Plan 5 days for 1, lots of greens");
    /* A few new dishes: the wish chips' controls are thumb-sized too. */
    await chip(page, "online").click();
    await addWish(page, "white beans");
    for (const target of [
      panel(page).getByRole("button", { name: "Must: white beans" }),
      panel(page).getByRole("button", { name: "Edit “white beans”" }),
      panel(page).getByRole("button", { name: "Remove “white beans”" }),
      panel(page).getByRole("button", { name: "Add a wish" }),
    ]) {
      const rect = await target.boundingBox();
      expect(rect?.height).toBeGreaterThanOrEqual(44);
      expect(rect?.width).toBeGreaterThanOrEqual(44);
    }
    await chip(page, "plan").click();
    await settledAxe(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    /* The header's "Waiting on you" count is whatever earlier specs in
     * the worker left held (1 in one run, none in another), and it moves
     * the link's text, so a mask can't cover it: hidden for the capture. */
    await page.addStyleTag({
      content: "[data-testid='waiting-count'] { display: none !important; }",
    });
    await snapshotPage(page, "curator-build-phone.png");
    /* Close keeps the words and the kind; nothing runs. */
    await panel(page).getByRole("button", { name: "Close Build it" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(askBox(page)).toHaveValue("Plan 5 days for 1, lots of greens");
    await expect(page.getByTestId("curator-run")).toHaveCount(0);
  });
});
