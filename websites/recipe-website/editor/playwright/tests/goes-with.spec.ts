import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/*
 * "What goes with this" under a main dish (docs/goes-with.md): a side, a
 * vegetable and a drink from the book, each with why, Swap, and a plan
 * started from the set. Written through the API over an empty fixture, so no
 * baseline has the section.
 */

const RECIPES = [
  {
    name: "Party Pernil",
    slug: "party-pernil",
    tags: ["main", "pork"],
    ingredients: ["1 pork shoulder", "2 limes"],
    instructions: [{ text: "Roast in a 325°F oven until it falls apart." }],
  },
  {
    name: "Rice and Beans",
    slug: "rice-and-beans",
    tags: ["side"],
    cookTime: 40,
    ingredients: ["2 cups rice"],
    instructions: [{ text: "Simmer until tender." }],
  },
  {
    name: "Plain Rice",
    slug: "plain-rice",
    tags: ["side"],
    cookTime: 15,
    ingredients: ["2 cups rice"],
    instructions: [{ text: "Simmer until tender." }],
  },
  {
    name: "Cucumber Salad",
    slug: "cucumber-salad",
    tags: ["salad"],
    prepTime: 10,
    ingredients: ["2 cucumbers"],
    instructions: [{ text: "Slice the cucumbers and toss." }],
  },
  {
    name: "Lime Rickey",
    slug: "lime-rickey",
    tags: ["drink", "zero-proof"],
    ingredients: ["1 lime", "6 oz seltzer"],
    instructions: [{ text: "Squeeze the lime over ice and top up." }],
  },
];

async function write(request: APIRequestContext, token: string) {
  const headers = { authorization: `Bearer ${token}` };
  for (const data of RECIPES) {
    const response = await request.post("/api/recipes", { headers, data });
    expect(response.status()).toBe(201);
  }
  const response = await request.post("/api/groups", {
    headers,
    data: {
      name: "Sunday Dinner",
      kind: "meal-plan",
      items: [{ recipe: "party-pernil" }, { recipe: "rice-and-beans" }],
    },
  });
  expect(response.status()).toBe(201);
}

test.beforeEach(async ({ request, resetData, createApiToken }) => {
  await resetData("front-page-only");
  await write(request, await createApiToken());
});

test("a visitor sees why each dish was picked, and swaps one", async ({
  page,
}) => {
  await page.goto("/recipe/party-pernil");
  const section = page.getByRole("region", { name: "What goes with this" });
  await expect(section.getByTestId("goes-with-side")).toContainText(
    "Rice and Beans",
  );
  await expect(section.getByTestId("goes-with-side")).toContainText(
    "Side · 40 min",
  );
  await expect(section.getByTestId("goes-with-why")).toHaveText([
    "On a plan with this",
    "Cold, and needs no oven",
    "Lime is in both",
  ]);
  await expect(section.getByTestId("goes-with-drink")).toContainText(
    "Drink · zero-proof",
  );
  await expect(section.getByText(/Start a plan/)).toHaveCount(0);
  await expectNoViolations(page);

  const swap = section.getByRole("button", {
    name: "Another side instead of Rice and Beans",
  });
  await expectHydrated(swap);
  await swap.click();
  await expect(section.getByTestId("goes-with-side")).toContainText(
    "Plain Rice",
  );
  await section.getByRole("link", { name: /Plain Rice/ }).click();
  await expect(page).toHaveURL(/\/recipe\/plain-rice$/);
  /* A side has no such section. */
  await expect(
    page.getByRole("heading", { level: 1, name: "Plain Rice" }),
  ).toBeVisible();
  await expect(page.getByTestId("goes-with")).toHaveCount(0);
});

test("the owner starts a plan with the set", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  await page.goto("/recipe/party-pernil");
  const section = page.getByTestId("goes-with");
  await expect(section).toContainText("On one of your plans with this");
  await section
    .getByRole("link", { name: "Start a plan with these 4" })
    .click();
  await expect(page).toHaveURL(/\/group\/new\?/);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
    "Party Pernil",
  );
  for (const { name, slug } of RECIPES) {
    if (slug === "plain-rice") continue;
    await expect(page.getByText(`Selected: ${name}`)).toBeVisible();
  }
});
