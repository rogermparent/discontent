import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { WCAG_TAGS } from "../support/a11y";
import { standInChat } from "../fixtures/llm/standInModel";

/*
 * 65i: "Get ready to cook" on the edit page — one job proposes the groups
 * (read by code from the parts the steps open), what each step uses and the
 * empty prep and cook times, all marked in the form, and nothing is stored
 * until Save. A stand-in model on loopback (`fixtures/llm/standInModel.ts`,
 * never a real one): a step that says "everything" brings in every line, and
 * the estimate is 20 min prep, 17 min cook. The suite pins the model off
 * (T18); this spec turns it on through the TEST_MODE-only
 * `/settings/test-llm`, and off again after each test.
 */
let model: Server;
let modelUrl: string;

test.beforeAll(async () => {
  model = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      response.writeHead(200, { "content-type": "application/json" });
      if (request.url === "/api/chat") {
        response.end(
          JSON.stringify(
            standInChat(JSON.parse(Buffer.concat(chunks).toString())),
          ),
        );
      } else {
        response.end(JSON.stringify({ models: [{ name: "qwen3:8b" }] }));
      }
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
  const response = await request.get(
    url
      ? `/settings/test-llm?url=${encodeURIComponent(url)}`
      : "/settings/test-llm",
  );
  expect(response.ok()).toBe(true);
}

const SLUG = "ready-tart";
const SAVE_WAIT = 45_000;

const STEPS = [
  "Make the crust: rub the butter into the flour. Bake 10 minutes.",
  "Make the filling: whisk the eggs and sugar, everything together.",
  "Pour into the crust and bake 25 minutes.",
];

/** A flat tart with no times and no source: nothing is fetched. */
async function writeTart(request: APIRequestContext, token: string) {
  const response = await request.post("/api/recipes", {
    headers: { authorization: `Bearer ${token}` },
    data: {
      name: "Ready Tart",
      slug: SLUG,
      description: "Two parts.",
      ingredients: ["1 cup flour", "1/2 cup butter", "2 eggs", "1/2 cup sugar"],
      instructions: STEPS,
    },
  });
  expect(response.status()).toBe(201);
}

async function stored(request: APIRequestContext) {
  return (await request.get(`/api/recipe/${SLUG}`)).json();
}

async function openEdit(page: Page) {
  await page.goto(`/recipe/${SLUG}/edit`);
  await fillSignInForm(page);
  await markdownEditorReady(page, "description");
}

async function getReady(page: Page) {
  const button = page.getByRole("button", {
    name: "Get ready to cook",
    exact: true,
  });
  await expectHydrated(button);
  await button.click();
  await expect(page.getByTestId("ready-summary")).toBeVisible({
    timeout: 30_000,
  });
}

async function axeClean(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations).toEqual([]);
}

test.describe("Get ready to cook (65i)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("importable-uploads");
  });

  test.afterEach(async ({ request }) => {
    await useModel(request);
  });

  test("proposes marked groups, step uses and times; nothing is stored until Save", async ({
    page,
    request,
    createApiToken,
  }) => {
    test.slow();
    await useModel(request, modelUrl);
    await writeTart(request, await createApiToken());
    await openEdit(page);
    await getReady(page);

    /* Each part says what it did. */
    await expect(page.getByTestId("ready-groups")).toContainText(
      "Grouped by the recipe's own steps, by code: steps — Crust, Filling; ingredients — Crust, Filling.",
    );
    await expect(page.getByTestId("ready-uses")).toContainText(
      "local model qwen3:8b suggests what step 2 uses — accept or dismiss each in Steps.",
    );
    await expect(page.getByTestId("ready-times")).toContainText(
      "Estimated by local model qwen3:8b: prep 20 min, cook 17 min",
    );
    await expect(page.getByTestId("ready-cook-view")).toContainText(
      "with every change kept, 2 groups,",
    );

    /* The groups are in, marked with 62n's bars. */
    await expect(page.getByTestId("groups-mark-ingredients")).toContainText(
      "Groups from the steps: Crust, Filling.",
    );
    await expect(page.getByTestId("groups-mark-instructions")).toContainText(
      "Groups from the steps: Crust, Filling.",
    );
    /* The times are set, marked "estimated". */
    const times = page.getByTestId("ready-estimated-times");
    await expect(times.getByTestId("fill-estimated-mark")).toHaveText([
      "estimated · prep time",
      "estimated · cook time",
    ]);
    /* Step 2's uses are offered, not applied. */
    await expect(
      page.getByRole("group", {
        name: /^Suggested by local model qwen3:8b for step 2: /,
      }),
    ).toBeVisible();
    await axeClean(page);

    /* Nothing stored yet. */
    const before = await stored(request);
    expect(before.instructions).toEqual(STEPS.map((text) => ({ text })));
    expect(before.prepTime ?? 0).toBe(0);

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`), {
      timeout: SAVE_WAIT,
    });
    const after = await stored(request);
    expect(
      after.instructions.map((entry: { name?: string }) => entry.name),
    ).toEqual(["Crust", "Filling"]);
    expect(
      after.ingredients
        .filter((line: { type?: string }) => line.type === "heading")
        .map((line: { ingredient: string }) => line.ingredient),
    ).toEqual(["Crust:", "Filling:"]);
    expect(after.prepTime).toBe(20);
    expect(after.cookTime).toBe(17);
    /* The offer nobody accepted is not saved. */
    expect(JSON.stringify(after.instructions)).not.toContain('"uses"');
  });

  test("Undo takes the groups and the times out again", async ({
    page,
    request,
    createApiToken,
  }) => {
    test.slow();
    await useModel(request, modelUrl);
    await writeTart(request, await createApiToken());
    await openEdit(page);
    await getReady(page);
    await expect(page.getByTestId("groups-mark-ingredients")).toBeVisible();

    await page.getByRole("button", { name: "Undo Get ready to cook" }).click();
    await expect(page.getByTestId("ready-message")).toContainText(
      "Undone: the groups are out again, the estimated times are cleared,",
    );
    await expect(page.getByTestId("groups-mark-ingredients")).toHaveCount(0);
    await expect(page.getByTestId("ready-estimated-times")).toHaveCount(0);
    await expect(page.getByTestId("step-uses-suggestion")).toHaveCount(0);
    await expect(page.getByTestId("recipe-form-changes")).toHaveText(
      "No changes",
    );
    /* The button is back, to ask again. */
    await expect(
      page.getByRole("button", { name: "Get ready to cook", exact: true }),
    ).toBeVisible();
  });
});
