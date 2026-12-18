import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext } from "@playwright/test";
import { test, expect, type Page } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { WCAG_TAGS, settleAnimations } from "../support/a11y";

/*
 * 56c (Roger's 54 b01): "replace my X plan with …" on `/curator`, run for
 * real on the `three-recipes-groups` corpus — its meal plan "Week of May 4"
 * has First Recipe, Second Recipe and a missing recipe. The model is a
 * stand-in Ollama on loopback (never a real one): it answers the plan's one
 * schema-bound read with "third recipe" as the dish named, and anything else
 * with a line. The replace ask itself, the plan and the dish are read in
 * code; the card holds Replace (a `group_set_items` the plan's code built)
 * and Save as a new plan (a `group_create`), and each is checked by what it
 * wrote, through the JSON API's group read.
 */
let model: Server;
let modelUrl: string;

/** The plan read's answer: the dish the ask names. */
const PLAN_READ = {
  name: "",
  holiday: "",
  servings: 0,
  dishes: [{ name: "third recipe", servings: 0, course: "" }],
  courses: [],
  count: 0,
  subject: "",
};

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
        format?: { properties?: Record<string, unknown> };
      };
      const content =
        body.format?.properties && "dishes" in body.format.properties
          ? JSON.stringify(PLAN_READ)
          : body.format
            ? "{}"
            : "Nothing to do here.";
      response.end(
        JSON.stringify({
          model: body.model,
          message: { role: "assistant", content },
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

async function useModel(request: APIRequestContext, url?: string) {
  const query = url
    ? `?url=${encodeURIComponent(url)}&agent=${encodeURIComponent("qwen3.5:9b")}`
    : "";
  const response = await request.get(`/settings/test-llm${query}`);
  expect(response.ok()).toBe(true);
}

const FIRST_VISIT = 30_000;
const RUN = 60_000;

const ASK = "replace my Week of May 4 plan with the third recipe";

/** The plan's recipes as the JSON API reads them. */
async function planItems(request: APIRequestContext, slug: string) {
  const response = await request.get(`/api/group/${slug}`);
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as {
    group: { name: string };
    items: { recipe?: string; label?: string }[];
  };
  return body;
}

/** Ask on `/curator` and wait for the run to finish. */
async function ask(page: Page) {
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
  await page.goto("/curator", { timeout: FIRST_VISIT });
  const box = page.getByLabel("What should the curator do?", { exact: true });
  await expectHydrated(box);
  await box.fill(ASK);
  await expect(
    page
      .getByTestId("curator-intents")
      .getByRole("button", { name: "Plan meals", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page).toHaveURL(/\/curator\?run=[0-9A-Z]{26}$/, {
    timeout: FIRST_VISIT,
  });
  await expect(page.getByTestId("curator-status")).toHaveText("Finished", {
    timeout: RUN,
  });
  return page.getByTestId("curator-replace-card");
}

test.describe("Curator: replace a plan (56c)", () => {
  test.beforeEach(async ({ request, resetData }) => {
    await resetData("three-recipes-groups");
    await useModel(request, modelUrl);
  });

  test.afterEach(async ({ request }) => {
    await useModel(request);
  });

  test("shows the plan before and after, and Replace writes the plan's items", async ({
    page,
    request,
  }) => {
    const card = await ask(page);
    await expect(card).toBeVisible();
    await expect(card).toContainText("Week of May 4");
    await expect(card).toContainText("nothing has changed yet");
    await expect(card.getByTestId("curator-chip")).toHaveText("Held");

    /* Before: what it has now, each dropped; After: the new list, added. */
    const before = card.getByTestId("curator-replace-before");
    const after = card.getByTestId("curator-replace-after");
    const beforeRows = before.getByTestId("curator-replace-row");
    await expect(beforeRows).toHaveCount(3);
    await expect(beforeRows.nth(0)).toContainText("Mon · Dinner");
    await expect(beforeRows.nth(0)).toContainText("First Recipe");
    await expect(beforeRows.nth(0)).toHaveAttribute("data-change", "dropped");
    await expect(
      beforeRows.nth(0).getByTestId("curator-replace-mark"),
    ).toHaveText("Dropped");
    await expect(beforeRows.nth(2)).toContainText("(missing)");
    const afterRows = after.getByTestId("curator-replace-row");
    await expect(afterRows).toHaveCount(1);
    await expect(afterRows.nth(0)).toContainText("Third Recipe");
    await expect(
      afterRows.nth(0).getByTestId("curator-replace-mark"),
    ).toHaveText("Added");
    await expect(card.getByTestId("curator-replace-summary")).toHaveText(
      "1 added, 3 dropped.",
    );
    /* The card is the review: no panel beside it. */
    await expect(page.getByTestId("curator-review")).toHaveCount(0);
    /*
     * 66t2: the sweep with the header released, as `curator.spec` does
     * (41f's Tf2). When the run ends its results take focus, and the page
     * stops wherever that scrolled it: a history link left straddling the
     * pinned header is one axe's target-size calls "partially obscured"
     * (16–18 px of 24, in 10 of 24 CI runs). Where it stops depends on
     * how many runs the history lists, and so on what ran before.
     */
    const chrome = await page.evaluate(() => {
      const was = document.documentElement.dataset.stickyChrome;
      document.documentElement.dataset.stickyChrome = "off";
      return was;
    });
    await settleAnimations(page);
    const results = await new AxeBuilder({ page })
      .withTags(WCAG_TAGS)
      .analyze();
    expect(results.violations).toEqual([]);
    await page.evaluate((was) => {
      if (was === undefined)
        delete document.documentElement.dataset.stickyChrome;
      else document.documentElement.dataset.stickyChrome = was;
    }, chrome);

    const replace = card.getByRole("button", {
      name: "Replace Week of May 4",
    });
    await expectHydrated(replace);
    await replace.click();
    const state = card.getByTestId("curator-replace-state");
    await expect(state).toContainText("Replaced.");
    await expect(state).toBeFocused();
    await expect(card.getByTestId("curator-chip")).toHaveText("Replaced");
    await expect(card.getByRole("button")).toHaveCount(0);

    /* Written: the plan's items are the new list; no new plan. */
    const plan = await planItems(request, "week-of-may-4");
    expect(plan.group.name).toBe("Week of May 4");
    expect(plan.items.map((item) => item.recipe)).toEqual(["third-recipe"]);
    const fresh = await request.get("/api/group/week-of-may-4-new");
    expect(fresh.status()).toBe(404);
  });

  test("Save as a new plan makes a new group and leaves the old one unchanged", async ({
    page,
    request,
  }) => {
    const card = await ask(page);
    const save = card.getByRole("button", { name: "Save as a new plan" });
    await expectHydrated(save);
    await save.click();
    /* 57c: the name field first, pre-filled with the suggestion; Enter
     * saves under it. */
    const field = card.getByLabel("Name the new plan", { exact: true });
    await expect(field).toHaveValue("Week of May 4 (new)");
    await expect(field).toBeFocused();
    await field.press("Enter");
    const state = card.getByTestId("curator-replace-state");
    await expect(state).toContainText("Saved as a new plan.");
    await expect(state).toBeFocused();
    await expect(
      state.getByRole("link", { name: "Open “Week of May 4 (new)”" }),
    ).toHaveAttribute("href", "/group/week-of-may-4-new");

    const made = await planItems(request, "week-of-may-4-new");
    expect(made.group.name).toBe("Week of May 4 (new)");
    expect(made.items.map((item) => item.recipe)).toEqual(["third-recipe"]);
    const old = await planItems(request, "week-of-may-4");
    expect(old.items.map((item) => item.recipe)).toEqual([
      "first-recipe",
      "second-recipe",
      "missing-recipe",
    ]);
  });

  test("57c: Save as a new plan under a name of your own — never one of your plans' names, the slug follows it, never a plan's that exists; Cancel saves nothing", async ({
    page,
    request,
  }) => {
    const card = await ask(page);
    const save = card.getByRole("button", { name: "Save as a new plan" });
    await expectHydrated(save);

    /* Cancel: nothing written, focus back on the button. */
    await save.click();
    const field = card.getByLabel("Name the new plan", { exact: true });
    await expect(field).toBeFocused();
    await card.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(field).toHaveCount(0);
    await expect(save).toBeFocused();
    await expect(card.getByTestId("curator-chip")).toHaveText("Held");

    /* Dc6: the name of a plan you have is refused — the field stays open
     * with the name typed, the reason shown, focus back on the field. */
    await save.click();
    await expect(field).toHaveValue("Week of May 4 (new)");
    await field.fill("week of MAY 4");
    await card.getByRole("button", { name: "Save", exact: true }).click();
    await expect(card.getByRole("alert")).toHaveText(
      "You already have a plan called “Week of May 4”; pick another name.",
    );
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("week of MAY 4");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(card.getByTestId("curator-chip")).toHaveText("Held");

    /* Another name whose slug is the old plan's: saved beside it at a
     * slug of its own, the old plan untouched. */
    await field.fill("Week of May 4.");
    await field.press("Enter");
    const state = card.getByTestId("curator-replace-state");
    await expect(state).toContainText("Saved as a new plan.");
    await expect(state).toBeFocused();
    await expect(
      state.getByRole("link", { name: "Open “Week of May 4.”" }),
    ).toHaveAttribute("href", "/group/week-of-may-4-2");

    const made = await planItems(request, "week-of-may-4-2");
    expect(made.group.name).toBe("Week of May 4.");
    expect(made.items.map((item) => item.recipe)).toEqual(["third-recipe"]);
    const old = await planItems(request, "week-of-may-4");
    expect(old.group.name).toBe("Week of May 4");
    expect(old.items.map((item) => item.recipe)).toEqual([
      "first-recipe",
      "second-recipe",
      "missing-recipe",
    ]);
    /* The suggestion's slug was never used. */
    const suggested = await request.get("/api/group/week-of-may-4-new");
    expect(suggested.status()).toBe(404);
  });
});
