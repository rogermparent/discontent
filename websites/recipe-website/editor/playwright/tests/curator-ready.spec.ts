import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext } from "@playwright/test";
import { test, expect, type Page } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { WCAG_TAGS } from "../support/a11y";
import { standInChat } from "../fixtures/llm/standInModel";

/*
 * 65i2: "get the X ready to cook" on `/curator` — the ask and the recipe
 * read in code, 65i's proposal (groups by code from the parts its steps
 * open, what a step uses, the empty times) held as one `recipe_update` with
 * a card that shows each part before and after, and nothing written until
 * Save. A stand-in Ollama on loopback (`fixtures/llm/standInModel.ts`, never
 * a real one): a step that says "everything" brings in every line, and the
 * estimate is 20 min prep, 17 min cook. Save is checked by what it wrote,
 * through the JSON API's recipe read.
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
  const query = url
    ? `?url=${encodeURIComponent(url)}&agent=${encodeURIComponent("qwen3.5:9b")}`
    : "";
  const response = await request.get(`/settings/test-llm${query}`);
  expect(response.ok()).toBe(true);
}

const FIRST_VISIT = 30_000;
const RUN = 60_000;
const SLUG = "ready-tart";
const ASK = "get the ready tart ready to cook";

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
      .getByRole("button", { name: "Get ready to cook", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page).toHaveURL(/\/curator\?run=[0-9A-Z]{26}$/, {
    timeout: FIRST_VISIT,
  });
  await expect(page.getByTestId("curator-status")).toHaveText("Finished", {
    timeout: RUN,
  });
  return page.getByTestId("curator-ready-card");
}

test.describe("Curator: get a recipe ready to cook (65i2)", () => {
  test.beforeEach(async ({ request, resetData }) => {
    await resetData("importable-uploads");
    await useModel(request, modelUrl);
  });

  test.afterEach(async ({ request }) => {
    await useModel(request);
  });

  test("holds one card with each part before and after; Save writes the recipe", async ({
    page,
    request,
    createApiToken,
  }) => {
    test.slow();
    await writeTart(request, await createApiToken());
    const card = await ask(page);
    await expect(card).toHaveCount(1);
    await expect(card).toHaveAttribute("data-slug", SLUG);
    await expect(card.getByTestId("curator-chip")).toHaveText("Held");
    await expect(card).toContainText("Nothing has changed yet");

    /* Groups: none now; Crust and Filling proposed, marked as changes. */
    const groups = card.getByTestId("curator-ready-groups");
    await expect(groups).toHaveAttribute("data-changes", "true");
    await expect(groups).toContainText("No groups: 3 steps");
    await expect(groups.getByTestId("curator-ready-part")).toHaveText([
      /^Crust · step 1/,
      /^Filling · steps 2–3/,
    ]);
    /* Step 2 says "everything": the stand-in brings in every line. */
    const uses = card.getByTestId("curator-ready-uses");
    await expect(uses).toHaveAttribute("data-changes", "true");
    await expect(uses.getByTestId("curator-ready-step").first()).toContainText(
      "Step 2",
    );
    /* Times: empty now, the stand-in's estimate marked so. */
    const times = card.getByTestId("curator-ready-times");
    await expect(times).toHaveAttribute("data-changes", "true");
    await expect(times).toContainText("Prep —, cook —");
    await expect(times).toContainText(
      "Prep 20 min (estimated), cook 17 min (estimated)",
    );
    await expect(card.getByTestId("curator-ready-cookview")).toContainText(
      "With these: 2 groups",
    );
    const results = await new AxeBuilder({ page })
      .withTags(WCAG_TAGS)
      .analyze();
    expect(results.violations).toEqual([]);

    /* Nothing stored yet. */
    const before = await stored(request);
    expect(before.instructions).toEqual(STEPS.map((text) => ({ text })));
    expect(before.prepTime ?? 0).toBe(0);

    const save = card.getByRole("button", { name: "Save Ready Tart's update" });
    await expectHydrated(save);
    await save.click();
    const state = card.getByTestId("curator-card-state");
    await expect(state).toContainText("Saved.");
    await expect(state).toBeFocused();
    await expect(card.getByTestId("curator-chip")).toHaveText("Saved");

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
  });
});
