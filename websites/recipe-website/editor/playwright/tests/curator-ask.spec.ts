import type { APIRequestContext, Route } from "@playwright/test";
import { test, expect, type Page } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectMode, expectNoViolations } from "../support/a11y";

/*
 * "Just ask" (Roger, 2026-12-25: "The builder vs prompt can be confusing,
 * and pre filling the form with text when selecting is not a good idea"):
 * `/curator`'s Ask step is one empty box. There is no builder and no kind to
 * pick; a ready ask runs as it is and writes nothing in the box; words that
 * don't say which kind get one question back. What the curator read is then
 * parts to tap on the run (`curator-intents.spec.ts`).
 * `/suggest` redirects here.
 *
 * A test model is on only so the page exists — no model is asked anything:
 * each start's POST and the run it opens are answered by the spec.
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

async function openCurator(page: Page, path = "/curator?job=ask") {
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
  await page.goto(path, { timeout: FIRST_VISIT });
  await expectHydrated(askBox(page));
}

const askBox = (page: Page) =>
  page.getByLabel("What are you after?", { exact: true });
const askButton = (page: Page) =>
  page.getByRole("button", { name: "Ask", exact: true });
const ready = (page: Page) => page.getByTestId("curator-ready-asks");
const which = (page: Page) => page.getByTestId("curator-which");
const ideas = (page: Page) => page.getByTestId("curator-ideas");

/** Axe with the pointer off the page: what was pressed keeps its hover. */
async function settledAxe(page: Page) {
  await page.mouse.move(0, 0);
  await expectNoViolations(page);
}

/* ------------------------------------------------------------------ */
/* A finished run, answered by the spec                                  */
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

/** A finished run's view: its ask, intent and the ready ask's choices. */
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
      /* The page asks once more after the end, from where it had read to. */
      const from = Number(
        new URL(route.request().url()).searchParams.get("transcriptFrom") ?? 0,
      );
      await route.fulfill({
        json: { ...view, transcript: view.transcript.slice(from) },
      });
    },
  );
}

/** Every start this page posts, answered with `job`. */
async function stubStarts(page: Page, job: string) {
  const posted: Record<string, unknown>[] = [];
  await page.route(
    (url) => url.pathname === "/api/agent",
    async (route) => {
      if (route.request().method() !== "POST") {
        await route.fallback();
        return;
      }
      posted.push(route.request().postDataJSON() as Record<string, unknown>);
      await route.fulfill({ status: 202, json: { job, status: "running" } });
    },
  );
  return posted;
}

const WEEK = "Plan 5 dinners this week for 1";
const BUILT = {
  what: "week",
  count: 5,
  people: 1,
  onHand: false,
  weeknight: false,
  wishes: [],
  kinds: [],
};

test.describe("Just ask", () => {
  test.beforeEach(async ({ page, request, resetData, createApiToken }) => {
    await resetData("one-recipe");
    await withQuickDinner(request, await createApiToken());
    await useModel(page, true);
  });

  test.afterEach(async ({ page }) => {
    await useModel(page, false);
  });

  test("a ready ask runs with one tap and never writes in the box", async ({
    page,
  }) => {
    const RUN = "01JD25A0READY000000000000A";
    const posted = await stubStarts(page, RUN);
    await stubRun(page, finishedRun(RUN, WEEK, "plan", BUILT));
    await openCurator(page);
    await expect(askBox(page)).toHaveValue("");
    await expect(askButton(page)).toBeDisabled();
    await expect(page.getByTestId("curator-intents")).toHaveCount(0);
    await expect(page.getByTestId("curator-build")).toHaveCount(0);
    /* No web search here: no ready ask for new recipes. */
    await expect(ready(page).getByRole("button")).toHaveText([
      "5 dinners this week for 1",
      "Dinner tonight from what I have",
      "One dinner for 8",
    ]);
    await askBox(page).fill("half a thought");

    /* Held open, so the box can be read while it starts. */
    let go = () => {};
    const gate = new Promise<void>((resolve) => (go = resolve));
    await page.route(
      (url) => url.pathname === "/api/agent",
      async (route) => {
        await gate;
        await route.fallback();
      },
    );
    await ready(page)
      .getByRole("button", { name: "5 dinners this week for 1" })
      .click();
    await expect(ready(page)).toContainText("Starting…");
    await expect(askBox(page)).toHaveValue("half a thought");
    go();
    await expect(page).toHaveURL(new RegExp(`run=${RUN}$`), {
      timeout: FIRST_VISIT,
    });
    expect(posted).toEqual([
      { prompt: WEEK, intent: "plan", built: BUILT, hold: true },
    ]);

    /* The run says how it was read; there is no builder to go back to. */
    await expect(page.getByTestId("curator-status")).toHaveText("Finished", {
      timeout: FIRST_VISIT,
    });
    await expect(page.getByTestId("curator-tile-kind")).toHaveText(
      "A meal plan",
    );
    await expect(
      page.getByRole("button", { name: "Change and run again" }),
    ).toHaveCount(0);
    await expect(
      page.getByLabel("Change it, or ask for more", { exact: true }),
    ).toHaveValue("");
    expect(posted).toHaveLength(1);
  });

  test("opens on the jobs, and the one picked decides", async ({ page }) => {
    const RUN = "01JD25A0PICKED00000000000A";
    const posted = await stubStarts(page, RUN);
    await stubRun(page, finishedRun(RUN, "find new recipes", "online"));
    await page.goto("/");
    await signIn(page);
    await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
    await page.goto("/curator", { timeout: FIRST_VISIT });
    const jobs = page.getByTestId("curator-jobs");
    await expect(jobs.getByRole("link")).toHaveText([
      /^Find new recipes online/,
      /^Pick from my recipes/,
      /^Plan dinners/,
      /^Cook what I have/,
      /^Compare recipes/,
      /^Tidy my recipes/,
      /^Something else/,
    ]);
    /* Tonight's ideas are the way to skip the ask. */
    await expect(page.getByTestId("curator-ideas-quick")).toContainText(
      "Weeknight Stir Fry",
    );

    /* The wrong one of the two, then the other with one tap. */
    const mine = jobs.getByRole("link", { name: /^Pick from my recipes/ });
    await expectHydrated(mine);
    await mine.click();
    await expect(page).toHaveURL(/\?job=mine$/);
    await expect(
      page.getByRole("heading", { name: "Pick from my recipes" }),
    ).toBeFocused();
    await expect(askBox(page)).toHaveValue("");
    await askBox(page).fill("find new recipes");
    await page
      .getByRole("link", { name: "Find new ones online instead" })
      .click();
    await expect(page).toHaveURL(/\?job=find$/);
    await expect(page.getByTestId("curator-job")).toContainText(
      "This looks on the web, not in your own recipes.",
    );
    await expect(askBox(page)).toHaveValue("find new recipes");
    /* No web search on this server: said, never a quiet look at home. */
    await expect(page.getByTestId("curator-no-search")).toBeVisible();

    /* Back is the other job, then the jobs, which say what is unsent. */
    await page.goBack();
    await expect(page).toHaveURL(/\?job=mine$/);
    await page.goBack();
    await expect(jobs).toBeVisible();
    await expect(page.getByTestId("curator-jobs-kept")).toContainText(
      "You typed “find new recipes”.",
    );
    await jobs.getByRole("link", { name: /^Find new recipes online/ }).click();
    await askButton(page).click();
    await expect(page).toHaveURL(new RegExp(`run=${RUN}$`), {
      timeout: FIRST_VISIT,
    });
    expect(posted).toEqual([
      { prompt: "find new recipes", intent: "online", hold: true },
    ]);
    /* And on the run, the other place is still one tap away. */
    await expect(page.getByTestId("curator-other-place")).toHaveText(
      "Pick from my recipes instead",
      { timeout: FIRST_VISIT },
    );
  });

  test("/suggest lands on the jobs; a handed ask keeps its words", async ({
    page,
  }) => {
    /* A guest signs in first. */
    await page.goto("/suggest");
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/");
    await signIn(page);
    await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
    await page.goto("/suggest", { timeout: FIRST_VISIT });
    await expect(page).toHaveURL(/\/curator$/);
    await expect(page.getByTestId("curator-jobs")).toBeVisible();
    await expect(
      page
        .getByRole("contentinfo")
        .getByRole("link", { name: "Suggestions", exact: true }),
    ).toHaveAttribute("href", "/suggest");

    await page.goto(
      `/suggest?prompt=${encodeURIComponent("tag my soups as winter")}&intent=organize`,
    );
    await expect(page).toHaveURL(/\/curator\?prompt=[^&]+&intent=organize$/);
    await expect(askBox(page)).toHaveValue("tag my soups as winter");
    await expect(page.getByTestId("curator-run")).toHaveCount(0);
    /* An old address with the builder's `?build=` is just the jobs. */
    await page.goto("/curator?build=plan");
    await expect(page.getByTestId("curator-jobs")).toBeVisible();

    /* Without a model (68s, f02) it is the no-AI picker, with no ask box. */
    await useModel(page, false);
    const response = await page.goto("/suggest");
    expect(response?.status()).toBe(200);
    await expect(page.getByTestId("curator-picker")).toBeVisible();
    await expect(askBox(page)).toHaveCount(0);
  });

  for (const mode of ["light", "dark"] as const) {
    test(`has no WCAG2AA violations in ${mode} mode`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await openCurator(page);
      await expectMode(page, mode);
      await settledAxe(page);
      for (const at of ["/curator", "/curator?job=find", "/curator?job=tidy"]) {
        await page.goto(at);
        await expect(page.locator("#curator-job-heading")).toBeVisible();
        await settledAxe(page);
      }
      await page.goto("/curator?job=ask");
      await expectHydrated(askBox(page));
      await askBox(page).fill("find new chicken recipes with rice");
      await expect(page.getByTestId("curator-ask-reading")).toContainText(
        "I'll look online for new recipes.",
      );
      await settledAxe(page);
      await askBox(page).fill("things to make in a takoyaki pan");
      await askButton(page).click();
      await expect(which(page)).toBeVisible();
      await settledAxe(page);
    });
  }
});

test.describe("Just ask @mobile", () => {
  test.beforeEach(async ({ page, request, resetData, createApiToken }) => {
    await resetData("one-recipe");
    await withQuickDinner(request, await createApiToken());
    await useModel(page, true);
  });

  test.afterEach(async ({ page }) => {
    await useModel(page, false);
  });

  test("the jobs, then Ask, are on the first screen, and everything is thumb-sized", async ({
    page,
  }) => {
    await openCurator(page);
    const fits = async () =>
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
    await fits();
    /* The button is in reach without scrolling (it sat two screens down). */
    const viewport = page.viewportSize();
    const button = await askButton(page).boundingBox();
    expect((button?.y ?? 9_999) + (button?.height ?? 0)).toBeLessThanOrEqual(
      viewport?.height ?? 0,
    );
    const thumbSized = async (scope: ReturnType<Page["getByTestId"]>) => {
      for (const target of await scope.getByRole("button").all()) {
        const rect = await target.boundingBox();
        expect(rect?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
    };
    await thumbSized(ready(page));
    await page.getByRole("link", { name: "All jobs" }).click();
    const jobs = page.getByTestId("curator-jobs").getByRole("link");
    await expect(jobs).toHaveCount(6);
    for (const job of await jobs.all()) {
      expect((await job.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await expect(ideas(page)).toBeVisible();
    await fits();
    await page.goBack();
    await askBox(page).fill("things to make in a takoyaki pan");
    await askButton(page).click();
    await thumbSized(which(page));
    await fits();
  });
});
