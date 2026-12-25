import { expectNoViolations } from "../support/a11y";
import { expect, test } from "../support/test";
import { fillSignInForm, signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * `/duplicates`: a pair found, looked at side by side, folded by a press and
 * undone by another, and two recipes said to be two. What a fold moves is in
 * `test/recipeFold.test.ts`.
 */

const BEANS = ["1 pound pinto beans", "1 onion", "2 tablespoons lard"];

test.describe("Recipes you have twice", () => {
  test.beforeEach(
    async ({
      page,
      request,
      resetData,
      initializeContentGit,
      createApiToken,
    }) => {
      await resetData("three-recipes");
      await initializeContentGit();
      const headers = { authorization: `Bearer ${await createApiToken()}` };
      for (const data of [
        { name: "Refried Beans", ingredients: BEANS },
        {
          name: "Homemade Refried Beans",
          ingredients: BEANS,
          notes: ["Soak overnight."],
        },
        {
          name: "Bean Burritos",
          ingredients: [
            "2 cups [beans](/recipe/homemade-refried-beans)",
            "8 tortillas",
          ],
        },
      ]) {
        const created = await request.post("/api/recipes", { headers, data });
        expect(created.status()).toBe(201);
      }
      await page.goto("/duplicates");
      await fillSignInForm(page);
    },
  );

  test("a pair is looked at, folded, and brought back", async ({ page }) => {
    const pair = page.getByTestId("twin-pair");
    await expect(pair).toHaveCount(1);
    await expect(pair).toContainText("All 3 ingredients the same");
    await expectNoViolations(page);

    await pair.getByRole("link", { name: /^Look at both/ }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: /^Keep / }),
    ).toBeVisible();
    /* Whichever was offered to stay, keep the one with the plain name. */
    if (
      await page
        .getByRole("heading", { level: 1, name: "Keep Homemade Refried Beans" })
        .isVisible()
    ) {
      await page.getByTestId("keep-the-other").click();
    }
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Keep Refried Beans",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByTestId("fold-follows")).toContainText(
      "Bean Burritos",
    );
    const note = page.getByRole("checkbox", { name: "Its note" });
    await expect(note).toBeChecked();
    await expectNoViolations(page);

    const fold = page.getByTestId("fold-twins");
    await expectHydrated(fold);
    await fold.click();
    await expect(page.getByTestId("duplicates-said")).toHaveText(
      "Homemade Refried Beans is folded into Refried Beans.",
      { timeout: 30_000 },
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "These two are one now" }),
    ).toBeVisible();

    /* The old address opens the one that was kept, with the note. */
    await page.goto("/recipe/homemade-refried-beans");
    await expect(page).toHaveURL(/\/recipe\/refried-beans$/);
    await expect(page.getByText("Soak overnight.")).toBeVisible();

    await page.goto("/duplicates");
    await expect(page.getByTestId("twin-pair")).toHaveCount(0);
    const undo = page
      .getByTestId("folded-lately")
      .getByRole("button", { name: "Undo: bring back Homemade Refried Beans" });
    await expectHydrated(undo);
    await undo.click();
    await expect(page.getByTestId("duplicates-said")).toHaveText(
      "Homemade Refried Beans is back, with everything that was in it.",
      { timeout: 30_000 },
    );
    await expect(page.getByTestId("twin-pair")).toHaveCount(1);
    await page.goto("/recipe/homemade-refried-beans");
    await expect(
      page.getByRole("heading", { level: 1, name: "Homemade Refried Beans" }),
    ).toBeVisible();
  });

  test("two recipes said to be two are not listed again", async ({ page }) => {
    const apart = page.getByRole("button", { name: /^Not the same/ });
    await expectHydrated(apart);
    await apart.click();
    await expect(page.getByTestId("duplicates-said")).toContainText(
      "stay two recipes",
      { timeout: 30_000 },
    );
    await expect(page.getByTestId("twin-pair")).toHaveCount(0);
    await page.getByText("1 pair you said isn’t the same").click();
    await page.getByRole("button", { name: /^Ask again/ }).click();
    await expect(page.getByTestId("twin-pair")).toHaveCount(1, {
      timeout: 30_000,
    });
  });

  test("a recipe and its own part have no fold button", async ({ page }) => {
    await page.goto(
      "/duplicates?keep=bean-burritos&fold=homemade-refried-beans",
    );
    await expect(
      page.getByText("is an ingredient of Bean Burritos"),
    ).toBeVisible();
    await expect(page.getByTestId("fold-twins")).toHaveCount(0);
  });
});

test("Search's Select opens any two picked recipes side by side", async ({
  page,
  resetData,
  initializeContentGit,
}) => {
  await resetData("three-recipes");
  await initializeContentGit();
  await page.goto("/search");
  await signIn(page);
  await page.goto("/search");
  const toggle = page.getByTestId("search-select-toggle");
  await expectHydrated(toggle);
  await toggle.click();
  const check = (name: string) =>
    page.getByRole("checkbox", { name: `Select ${name}`, exact: true });
  await check("First Recipe").click();
  await expect(page.getByTestId("search-select-twins")).toHaveCount(0);
  await check("Second Recipe").click();
  await page.getByTestId("search-select-twins").click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Keep First Recipe" }),
  ).toBeVisible({ timeout: 30_000 });
});

test("Compare opens the two it has side by side as one fold, signed in", async ({
  page,
  resetData,
  initializeContentGit,
}) => {
  await resetData("three-recipes");
  await initializeContentGit();
  const compare = "/compare?r=second-recipe,first-recipe";
  await page.goto(compare);
  await expect(page.getByTestId("compare-summary")).toBeVisible();
  await expect(page.getByTestId("compare-twins")).toHaveCount(0);
  await signIn(page);
  await page.goto(compare);
  await page.getByTestId("compare-twins").click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Keep Second Recipe" }),
  ).toBeVisible({ timeout: 30_000 });
});
