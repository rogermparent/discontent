import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import {
  fillSignInForm,
  markdownEditorReady,
  signIn,
} from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { WCAG_TAGS } from "../support/a11y";
import { standInChat } from "../fixtures/llm/standInModel";

/*
 * 58b: nutrition. The recipe page's Nutrition panel (a closed disclosure the
 * reader opens; per serving, or the whole recipe scaled with the scaler;
 * what it counted; how each line was worked out), the edit page's Add
 * nutrition with a stand-in model on loopback (never a real one) — the
 * gochujang the bank lacks asked, marked ≈ Model, kept, saved to the bank
 * with its own click — and Settings › Conversions › Nutrition (add,
 * refuse, remove).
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

async function writeRecipe(
  request: APIRequestContext,
  token: string,
  recipe: {
    slug: string;
    name: string;
    ingredients: string[];
    recipeYield?: string;
    tags?: string[];
  },
): Promise<void> {
  const response = await request.post("/api/recipes", {
    headers: { authorization: `Bearer ${token}` },
    data: { ...recipe, instructions: ["Bake until golden."] },
  });
  expect(response.status()).toBe(201);
}

async function axeClean(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations).toEqual([]);
}

const CAKE = {
  slug: "plain-nutrition-cake",
  name: "Plain Nutrition Cake",
  recipeYield: "4 servings",
  tags: ["dessert"],
  ingredients: [
    "2 cups all-purpose flour",
    "1 cup granulated sugar",
    "2 eggs",
    "salt to taste",
    "2 bay leaves",
  ],
};

test.describe("The Nutrition panel on the recipe page (58b)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("three-recipes");
  });

  test("per serving, the whole recipe scaled, what it counted, and how", async ({
    page,
    request,
    createApiToken,
  }) => {
    await writeRecipe(request, await createApiToken(), CAKE);
    await page.goto(`/recipe/${CAKE.slug}`);
    const toggle = page.getByTestId("nutrition-toggle");
    await expectHydrated(toggle);
    /* Opt-in, like Show grams: closed, its button says the calories. */
    await expect(
      page.getByRole("heading", { name: "Nutrition", exact: true }),
    ).toBeVisible();
    await expect(toggle).toHaveText("450 kcal a serving");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("nutrition-facts")).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const facts = page.getByTestId("nutrition-facts");
    await expect(facts).toBeVisible();
    await expect(page.getByTestId("nutrition-servings")).toHaveText(
      "Per serving · 4 servings",
    );
    const calories = page.getByTestId("nutrition-row-kcal");
    await expect(calories).toContainText("Calories");
    await expect(calories).toContainText("450");
    await expect(page.getByTestId("nutrition-row-protein")).toContainText(
      "9 g",
    );
    await expect(page.getByTestId("nutrition-row-addedSugars")).toContainText(
      "Added sugars",
    );
    await expect(page.getByTestId("nutrition-coverage")).toHaveText(
      "From 4 of 5 lines. Not counted: salt to taste.",
    );
    await expect(facts).toContainText(
      "Added sugars are worked out from the sweeteners: granulated sugar.",
    );

    /* The scaler doesn't move a serving; the whole recipe follows it. */
    await page.getByRole("button", { name: /2× \(Double batch\)/ }).click();
    await expect(calories).toContainText("450");
    const view = page.getByRole("group", { name: "Nutrition for" });
    await view.getByRole("button", { name: "Whole recipe" }).click();
    await expect(page.getByTestId("nutrition-servings")).toHaveText(
      "The whole recipe, scaled ×2 · 4 servings",
    );
    await expect(calories).toContainText("3580");
    await expect(page.getByTestId("nutrition-row-protein")).toContainText(
      "75 g",
    );
    await page.getByRole("button", { name: /^1× \(Single batch\)/ }).click();
    await expect(calories).toContainText("1790");

    /* How this was worked out: each line, its grams and its source. */
    await page.getByText("How this was worked out").click();
    const lines = page.getByTestId("nutrition-line");
    await expect(lines).toHaveCount(5);
    await expect(lines.nth(0)).toContainText("240 g");
    await expect(lines.nth(0)).toContainText("USDA (built in)");
    await expect(lines.nth(3)).toContainText("as needed: not counted");
    await expect(lines.nth(4)).toContainText("a house estimate of one piece");
    await axeClean(page);

    /* The reader's choices stay in this browser. */
    await page.reload();
    await expectHydrated(page.getByTestId("nutrition-toggle"));
    await expect(page.getByTestId("nutrition-facts")).toBeVisible();
    await expect(
      page
        .getByRole("group", { name: "Nutrition for" })
        .getByRole("button", { name: "Whole recipe" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("The source page's own label on the recipe page (58c)", () => {
  test("an imported label shows beside the worked-out one, marked when they differ", async ({
    page,
    resetData,
    baseURL,
  }) => {
    /* The naan page in the fixtures carries a JSON-LD NutritionInformation:
       200 calories, "1 piece (70g)". Import it the way a person would. */
    await resetData("importable-uploads");
    await page.goto("/new-recipe");
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");
    const importButton = page.getByRole("button", {
      name: "Import",
      exact: true,
    });
    await expectHydrated(importButton);
    await page
      .getByLabel("Import from URL", { exact: true })
      .fill(new URL("/uploads/naan.html", baseURL!).href);
    await importButton.click();
    await expect(page.locator('#recipe-form [name="name"]')).toHaveValue(
      "Naan",
    );
    await page
      .getByRole("button", { name: "Create recipe", exact: true })
      .click();
    await expect(page).toHaveURL(/\/recipe\/naan$/, { timeout: 15_000 });

    const toggle = page.getByTestId("nutrition-toggle");
    await expectHydrated(toggle);
    /* Closed by default; its calories stay the worked-out value. */
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("nutrition-page-kcal")).toHaveCount(0);
    await toggle.click();

    const heading = page.getByRole("columnheader", {
      name: "From the source page",
    });
    await expect(heading).toBeVisible();
    await expect(
      page.getByRole("columnheader", { name: "Worked out" }),
    ).toBeVisible();
    await expect(page.getByTestId("nutrition-page-kcal")).toHaveText("200");
    await expect(page.getByTestId("nutrition-page-fat")).toHaveText("8 g");
    await expect(page.getByTestId("nutrition-page-sodium")).toHaveText(
      "300 mg",
    );
    /* A nutrient the page didn't state is a dash, said as "not stated". */
    await expect(page.getByTestId("nutrition-page-calcium")).toContainText(
      "not stated",
    );
    await expect(page.getByTestId("nutrition-page-serving")).toHaveText(
      "1 piece (70g)",
    );

    /* More than 25% apart is said; within it, nothing is. */
    const workedText = await page
      .getByTestId("nutrition-worked-kcal")
      .innerText();
    const kcal = Number(
      (workedText.match(/\d[\d,]*/g) ?? []).pop()?.replace(/,/g, ""),
    );
    expect(Number.isFinite(kcal)).toBe(true);
    const differs = Math.abs(kcal - 200) / 200 > 0.25;
    await expect(page.getByTestId("nutrition-differ")).toHaveCount(
      differs ? 1 : 0,
    );
    if (differs) {
      await expect(page.getByTestId("nutrition-differ")).toContainText(
        "The page and the worked-out label differ.",
      );
      await expect(page.getByTestId("nutrition-differ")).toContainText(
        `The page says 200 kcal a serving; the worked-out label ${kcal}`,
      );
    }

    /* The page's label is per serving: the whole recipe says so. */
    await page
      .getByRole("group", { name: "Nutrition for" })
      .getByRole("button", { name: "Whole recipe" })
      .click();
    await expect(page.getByTestId("nutrition-page-kcal")).toHaveCount(0);
    await expect(page.getByTestId("nutrition-page-whole")).toBeVisible();
    await page
      .getByRole("group", { name: "Nutrition for" })
      .getByRole("button", { name: "Per serving" })
      .click();
    await expect(page.getByTestId("nutrition-page-kcal")).toHaveText("200");
    await axeClean(page);
  });
});

test.describe("Add nutrition on the edit page (58b)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("three-recipes");
  });

  test.afterEach(async ({ request }) => {
    await useModel(request);
  });

  test("the bank, then the model for what it lacks; Keep, then Save to the bank; the yield kept", async ({
    page,
    request,
    createApiToken,
  }) => {
    test.slow();
    await useModel(request, modelUrl);
    const slug = "gochujang-eggs";
    await writeRecipe(request, await createApiToken(), {
      slug,
      name: "Gochujang Eggs",
      tags: ["breakfast"],
      ingredients: ["4 eggs", "30 g gochujang", "salt to taste"],
    });
    await page.goto(`/recipe/${slug}/edit`);
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");

    const open = page.getByRole("button", {
      name: "Add nutrition",
      exact: true,
    });
    await expectHydrated(open);
    await open.click();
    const panel = page.getByTestId("nutrition-add-panel");
    await expect(panel).toBeVisible();

    /* 1 · The bank: the eggs count; the gochujang isn't in it. */
    await expect(page.getByTestId("nutrition-bank-step")).toHaveText(
      "1 of 3 lines counted from the bank (USDA built in, yours over it).",
      { timeout: 30_000 },
    );
    await expect(page.getByTestId("nutrition-missing")).toContainText(
      "30 g gochujang — not in the bank",
    );
    await expect(panel.getByTestId("nutrition-coverage")).toContainText(
      "From 1 of 3 lines (86% by weight).",
    );

    /* 2 · The model: marked ≈ until kept, and the label counts it at once. */
    await panel
      .getByRole("button", { name: "Ask the model for the missing" })
      .click();
    await expect(panel).toContainText("1 estimated by", { timeout: 30_000 });
    const mark = page.getByTestId("nutrition-mark");
    await expect(mark).toHaveCount(1);
    await expect(mark).toContainText("≈ Model");
    await expect(mark).toContainText("gochujang");
    await expect(mark).toContainText("195 kcal");
    await expect(page.getByTestId("nutrition-bank-step")).toHaveText(
      "2 of 3 lines counted from the bank (USDA built in, yours over it).",
    );
    await expect(panel.getByTestId("nutrition-row-kcal")).toContainText("≈");
    /* Nothing is in the recipe to review: Save isn't held. */
    await expect(
      page.getByRole("button", { name: "Save", exact: true }),
    ).toBeEnabled();
    await axeClean(page);

    /* Keep, then the bank write is its own click. */
    await page
      .getByRole("button", {
        name: "Keep the model's values for gochujang",
        exact: true,
      })
      .click();
    const save = page.getByRole("button", {
      name: "Save to the bank: gochujang",
      exact: true,
    });
    await expect(save).toBeFocused();
    await expect(mark).toContainText("Kept · ≈ Model");
    await save.click();
    await expect(mark).toContainText("Saved: gochujang, 195 kcal per 100 g.");

    /* 3 · Servings: no yield, so the estimate, kept into the form. */
    await expect(
      panel.getByTestId("nutrition-servings-estimate"),
    ).toContainText("≈ 1 serving, worked out from");
    await panel.getByRole("button", { name: "Keep as the yield" }).click();
    await expect(panel).toContainText(
      "Yield set to “1 serving”: it is saved with the recipe.",
    );
    await expect(page.locator('input[name="recipeYield"]')).toHaveValue(
      "1 serving",
    );
    await expect(
      page.getByRole("textbox", { name: "Yield", exact: true }),
    ).toHaveText("1 serving");

    /* The bank has it, and Settings lists it as the model's, kept. */
    await page.goto("/settings/conversions");
    const row = page
      .getByTestId("nutrition-bank-row")
      .filter({ hasText: "gochujang" });
    await expect(row).toContainText("Yours");
    await expect(row).toContainText("the model's, kept");
  });
});

test.describe("Settings › Conversions › Nutrition (58b)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("three-recipes");
  });

  test("add, refuse what doesn't add up, remove", async ({ page }) => {
    await page.goto("/");
    await signIn(page);
    await page.goto("/settings/conversions");
    const form = page.getByRole("form", { name: "Add nutrition" });
    const name = form.getByLabel("Ingredient", { exact: true });
    await expectHydrated(name);
    await expect(page.getByTestId("nutrition-bank-empty")).toBeVisible();
    await axeClean(page);

    const values: Record<string, string> = {
      "Calories (kcal)": "195",
      "Fat (g)": "1.6",
      "Saturated fat (g)": "0.3",
      "Cholesterol (mg)": "0",
      "Sodium (mg)": "2400",
      "Carbohydrate (g)": "43",
      "Fiber (g)": "2",
      "Total sugars (g)": "21",
      "Protein (g)": "4.4",
      "Potassium (mg)": "300",
      "Calcium (mg)": "30",
      "Iron (mg)": "2",
    };
    await name.fill("gochujang");
    for (const [label, value] of Object.entries(values)) {
      await form.getByLabel(label, { exact: true }).fill(value);
    }
    const status = page.getByTestId("nutrition-bank").getByRole("status");

    /* 500 kcal from macros that give 200: refused on the server. */
    await form.getByLabel("Calories (kcal)", { exact: true }).fill("500");
    await form.getByRole("button", { name: "Add" }).click();
    await expect(status).toContainText("Those nutrients don't add up");
    await expect(page.getByTestId("nutrition-bank-row")).toHaveCount(0);

    await form.getByLabel("Calories (kcal)", { exact: true }).fill("195");
    await form.getByRole("button", { name: "Add" }).click();
    await expect(status).toHaveText("Saved gochujang: 195 kcal per 100 g.");
    const row = page
      .getByTestId("nutrition-bank-row")
      .filter({ hasText: "gochujang" });
    await expect(row).toContainText("Yours");
    await expect(row).toContainText("195 kcal");
    await axeClean(page);

    await row.getByRole("button", { name: "Remove gochujang" }).click();
    await expect(status).toHaveText("Removed gochujang.");
    await expect(page.getByTestId("nutrition-bank-row")).toHaveCount(0);
  });
});
