import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../support/test";
import {
  fillSignInForm,
  markdownEditorReady,
  signIn,
} from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";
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
    await expectNoViolations(page);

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
    await expectNoViolations(page);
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
    await expectNoViolations(page);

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
    await expectNoViolations(page);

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
    await expectNoViolations(page);

    await row.getByRole("button", { name: "Remove gochujang" }).click();
    await expect(status).toHaveText("Removed gochujang.");
    await expect(page.getByTestId("nutrition-bank-row")).toHaveCount(0);
  });
});

/** 59a: a crust of butter or of oil, a set the reader picks from. */
const CRUST = {
  slug: "butter-or-oil-crust",
  name: "Butter or Oil Crust",
  recipeYield: "4 servings",
  tags: ["side"],
  ingredients: [
    "2 cups all-purpose flour",
    { ingredient: "For the butter crust", type: "heading", choice: "Fat" },
    "1/2 cup butter",
    { ingredient: "For the oil crust", type: "heading", choice: "Fat" },
    "1/4 cup olive oil",
  ],
  instructions: [
    { text: "Mix the flour with a pinch of salt." },
    {
      name: "Butter crust",
      choice: "Fat",
      instructions: [{ text: "Cut in the butter." }],
    },
    {
      name: "Oil crust",
      choice: "Fat",
      instructions: [{ text: "Stir in the oil." }],
    },
    { text: "Roll out and bake." },
  ],
};

async function writeCrust(request: APIRequestContext, token: string) {
  const response = await request.post("/api/recipes", {
    headers: { authorization: `Bearer ${token}` },
    data: CRUST,
  });
  expect(response.status()).toBe(201);
}

test.describe("Nutrition choices (59a)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("three-recipes");
  });

  test("the label follows the reader's pick, and Compare options sets the options side by side", async ({
    page,
    request,
    createApiToken,
  }) => {
    await writeCrust(request, await createApiToken());
    await page.goto(`/recipe/${CRUST.slug}`);
    const fat = page.getByRole("radiogroup", { name: "Fat", exact: true });
    const oil = fat.getByRole("radio", { name: "Oil crust", exact: true });
    await expectHydrated(oil);
    const toggle = page.getByTestId("nutrition-toggle");
    /* The default path: the butter crust. */
    await expect(toggle).toHaveText("420 kcal a serving");
    await toggle.click();
    await expect(page.getByTestId("nutrition-worked-kcal")).toHaveText("420");
    await expect(page.getByTestId("nutrition-counted-with")).toHaveText(
      "Counted with Butter crust (Fat).",
    );

    /* Pick the oil crust: the label, its details and the button follow. */
    await oil.click();
    await expect(toggle).toHaveText("330 kcal a serving");
    await expect(page.getByTestId("nutrition-worked-kcal")).toHaveText("330");
    await expect(page.getByTestId("nutrition-worked-cholesterol")).toHaveText(
      "0 mg",
    );
    await expect(page.getByTestId("nutrition-counted-with")).toHaveText(
      "Counted with Oil crust (Fat).",
    );
    await page.getByText("How this was worked out").click();
    const lines = page.getByTestId("nutrition-line");
    await expect(lines).toHaveCount(2);
    await expect(lines.nth(1)).toContainText("1/4 cup olive oil");

    /* Compare options: each option's own share of a serving, and the label with it. */
    await page.getByText("Compare options", { exact: true }).click();
    const compare = page.getByRole("table", { name: "Fat", exact: true });
    await expect(
      compare.getByRole("columnheader", { name: "Protein" }),
    ).toBeVisible();
    const butterRow = compare.getByRole("row", { name: /^Butter crust/ });
    const oilRow = compare.getByRole("row", { name: /^Oil crust/ });
    await expect(butterRow.getByRole("cell")).toHaveText([
      "200",
      "0 g",
      "23 g",
      "0 g",
      "420",
    ]);
    await expect(oilRow.getByRole("cell")).toHaveText([
      "110",
      "0 g",
      "13 g",
      "0 g",
      "330",
    ]);
    await expect(oilRow).toHaveAttribute("data-picked", "true");
    /* The rail is scrolled inside itself here, so its pinned header half
     * covers the toggle: target size is judged with the chrome released, as
     * `accessibility.spec.ts` does. */
    await expectNoViolations(page, { disable: ["target-size"] });
    await page.evaluate(() => {
      document.documentElement.dataset.stickyChrome = "off";
    });
    await expectNoViolations(page, { only: ["target-size"] });
    await page.evaluate(() => {
      delete document.documentElement.dataset.stickyChrome;
    });

    /* Back to butter: the label follows again. */
    await fat.getByRole("radio", { name: "Butter crust", exact: true }).click();
    await expect(page.getByTestId("nutrition-worked-kcal")).toHaveText("420");
    await expect(butterRow).toHaveAttribute("data-picked", "true");
  });

  test("Settings › Plain names mean: a select saves, and the label counts it", async ({
    page,
    request,
    createApiToken,
  }) => {
    await writeCrust(request, await createApiToken());
    await page.goto("/");
    await signIn(page);
    await page.goto(`/recipe/${CRUST.slug}`);
    const toggle = page.getByTestId("nutrition-toggle");
    await expectHydrated(toggle);
    await toggle.click();
    await expect(page.getByTestId("nutrition-worked-sodium")).toHaveText(
      "184 mg",
    );

    await page.goto("/settings/conversions");
    const butter = page.getByRole("combobox", { name: "Butter", exact: true });
    await expectHydrated(butter);
    await expect(butter).toHaveText("Salted (built in)");
    await expectNoViolations(page);
    await butter.click();
    await page.getByRole("option", { name: "Unsalted", exact: true }).click();
    const status = page.getByTestId("plain-names").getByRole("status");
    await expect(status).toHaveText("Plain “butter” now counts as unsalted.");
    await expect(butter).toHaveText("Unsalted");
    await expect(page.getByText("USDA: Butter, without salt")).toBeVisible();

    /* Kept: the page reads it back, and the recipe's label counts it. */
    await page.reload();
    await expect(
      page.getByRole("combobox", { name: "Butter", exact: true }),
    ).toHaveText("Unsalted");
    await page.goto(`/recipe/${CRUST.slug}`);
    await expectHydrated(page.getByTestId("nutrition-toggle"));
    await expect(page.getByTestId("nutrition-worked-sodium")).toHaveText(
      "4 mg",
    );
    await page.getByText("How this was worked out").click();
    await expect(page.getByTestId("nutrition-line").nth(1)).toContainText(
      "plain “butter” is unsalted (your choice)",
    );
  });

  test("Compare options on the edit page's Add nutrition panel", async ({
    page,
    request,
    createApiToken,
  }) => {
    await writeCrust(request, await createApiToken());
    await page.goto(`/recipe/${CRUST.slug}/edit`);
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
    await panel.getByText("Compare options", { exact: true }).click({
      timeout: 30_000,
    });
    const compare = panel.getByRole("table", { name: "Fat", exact: true });
    await expect(
      compare.getByRole("columnheader", { name: "Protein" }),
    ).toBeVisible();
    await expect(
      compare.getByRole("row", { name: /^Butter crust/ }).getByRole("cell"),
    ).toHaveText(["200", "0 g", "23 g", "0 g", "420"]);
    await expect(
      compare.getByRole("row", { name: /^Oil crust/ }).getByRole("cell"),
    ).toHaveText(["110", "0 g", "13 g", "0 g", "330"]);
    /* Every combination is worked out here: no first-options note. */
    await expect(panel.getByTestId("nutrition-compare-fallback")).toHaveCount(
      0,
    );
    await expectNoViolations(page);
  });
});

/* 60c: a kind's own weights (Roger's a03). Two skin-on breasts weigh
 * USDA's skin-on half breast, 145 g each (65d: built in, where the plain
 * name's is 174 g), until a weight of yours for "with skin" is set. */
const SKIN_ON = {
  slug: "skin-on-breasts",
  name: "Skin-on Breasts",
  recipeYield: "2 servings",
  tags: ["main"],
  ingredients: ["2 skin-on chicken breasts", "1 tbsp olive oil"],
};

test.describe("Kind weights (60c)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("three-recipes");
  });

  test("Settings › Weights: a kind's own piece weight saves, refuses out of bounds, keeps the focus, and the label counts it", async ({
    page,
    request,
    createApiToken,
  }) => {
    await writeRecipe(request, await createApiToken(), SKIN_ON);
    await page.goto("/");
    await signIn(page);
    await page.goto(`/recipe/${SKIN_ON.slug}`);
    const toggle = page.getByTestId("nutrition-toggle");
    await expectHydrated(toggle);
    await expect(toggle).toHaveText("300 kcal a serving");

    await page.goto("/settings/conversions");
    const chicken = page.locator(
      '[data-testid="plain-name"][data-name="chicken breast"]',
    );
    await expectHydrated(
      chicken.getByRole("combobox", { name: "Chicken breast", exact: true }),
    );
    /* Closed by default. */
    const breast = chicken.getByLabel("One breast (g)", { exact: true });
    await expect(breast.first()).toBeHidden();
    const weights = chicken.getByTestId("kind-weights").locator("summary");
    await expect(weights).toHaveText("Weights for Chicken breast");
    await weights.click();
    const withSkin = chicken.getByRole("group", { name: /^With skin/ });
    const field = withSkin.getByLabel("One breast (g)", { exact: true });
    await expect(field).toHaveAttribute("placeholder", "145");
    /* 65d: marked as USDA's, so yours can override it. */
    await expect(withSkin.getByTestId("kind-weight-usda")).toHaveText(
      "Built in from USDA: one breast 145 g (SR Legacy 171474, ½ breast, bone removed). Yours, if set, counts instead.",
    );
    await expectNoViolations(page);

    /* A negative cup reaches the server (the form is noValidate, so the
     * browser's own tooltip for min=0 doesn't pre-empt it) and is said
     * inline, the focus on the kind's first field (60c review). */
    const save = withSkin.getByRole("button", { name: "Save", exact: true });
    const cup = withSkin.getByLabel("A cup (g)", { exact: true });
    await cup.fill("-5");
    await save.click();
    await expect(withSkin.getByRole("alert")).toContainText(
      "a cup of with skin chicken breast must weigh 1–1,000 g",
    );
    await expect(field).toBeFocused();
    await cup.fill("");

    /* Out of bounds: said beside the kind, nothing written. */
    await field.fill("20000");
    await save.click();
    await expect(withSkin.getByRole("alert")).toContainText(
      "one breast must weigh between 0 and 10 kg",
    );
    await expect(field).toHaveAttribute("aria-invalid", "true");

    await field.fill("200");
    await save.click();
    const status = page.getByTestId("plain-names").getByRole("status");
    await expect(status).toHaveText(
      "Saved your weights for with skin chicken breast.",
    );
    await expect(withSkin.getByLabel("One breast (g)")).toHaveValue("200");
    await expect(withSkin.getByRole("alert")).toHaveCount(0);
    /* The row stays mounted: the focus is on its first field, not the body. */
    await expect(field).toBeFocused();
    await expectNoViolations(page);

    /* Clear keeps the focus too, and then says there is nothing to clear. */
    const clear = withSkin.getByRole("button", {
      name: "Clear your weights for with skin chicken breast",
    });
    await clear.click();
    await expect(status).toHaveText(
      "With skin chicken breast weighs as built in again.",
    );
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
    await expect(clear).toHaveAttribute("aria-disabled", "true");

    /* Enter in the field saves it again. */
    await field.fill("200");
    await field.press("Enter");
    await expect(status).toHaveText(
      "Saved your weights for with skin chicken breast.",
    );
    await expect(field).toBeFocused();
    await expect(clear).not.toHaveAttribute("aria-disabled", "true");

    /* Kept: the page reads it back. */
    await page.reload();
    const again = page.locator(
      '[data-testid="plain-name"][data-name="chicken breast"]',
    );
    await expectHydrated(
      again.getByRole("combobox", { name: "Chicken breast", exact: true }),
    );
    const kept = again.getByTestId("kind-weights").locator("summary");
    await expect(kept).toHaveText("Weights for Chicken breast (yours set)");
    await kept.click();
    await expect(
      again
        .getByRole("group", { name: /^With skin/ })
        .getByLabel("One breast (g)", { exact: true }),
    ).toHaveValue("200");

    /* The recipe's label counts it, and its details say so. */
    await page.goto(`/recipe/${SKIN_ON.slug}`);
    await expectHydrated(page.getByTestId("nutrition-toggle"));
    await expect(page.getByTestId("nutrition-toggle")).toHaveText(
      "400 kcal a serving",
    );
    await page.getByTestId("nutrition-toggle").click();
    await page.getByText("How this was worked out").click();
    await expect(page.getByTestId("nutrition-line").first()).toContainText(
      "2 × breast, 200 g each (your weight)",
    );
    await expectNoViolations(page);
  });
});
