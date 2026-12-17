import { test, expect } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";

/*
 * 65k: a plan with the same recipe twice under different variations —
 * Roger's ask, Classic Linzer Cookies as one batch of almonds and one of
 * pistachios. The recipe's lines are copied (its nut line is an "X or Y"
 * line, no `choice` set) and written through the API on the `shopping`
 * fixture. The group form's "Split by" makes the two rows, the plan page
 * names each batch and links to it, each link opens the recipe on its
 * side, and the plan's shopping list holds both nuts.
 */

const SLUG = "classic-linzer-cookies";

const LINZER = {
  name: "Classic Linzer Cookies",
  slug: SLUG,
  ingredients: [
    '<Multiplyable baseNumber="2/3" /> cup (<Multiplyable baseNumber="65" />g) almonds or pistachios*',
    '<Multiplyable baseNumber="1/3" /> cup (<Multiplyable baseNumber="67" />g) packed light or dark brown sugar',
    '<Multiplyable baseNumber="2 1/2" /> cups (<Multiplyable baseNumber="313" />g) all-purpose flour (spooned & leveled), plus more for rolling out',
    '<Multiplyable baseNumber="1" /> teaspoon ground cinnamon',
    '<Multiplyable baseNumber="1" /> cup (<Multiplyable baseNumber="226" />g) unsalted butter, softened to room temperature',
    '<Multiplyable baseNumber="1/2" /> cup (about <Multiplyable baseNumber="150" />g) jam or preserves, such as raspberry or apricot',
  ],
  instructions: [
    {
      text: "Place the nuts and brown sugar in a food processor. Pulse into a very fine crumb.",
    },
    { text: "Spread 1/2 teaspoon of jam on the bottom of each whole cookie." },
  ],
};

test.describe("A plan with one recipe twice, per variation (65k)", () => {
  test.beforeEach(
    async ({ resetData, initializeContentGit, request, createApiToken }) => {
      await resetData("shopping");
      await initializeContentGit();
      const response = await request.post("/api/recipes", {
        headers: { authorization: `Bearer ${await createApiToken()}` },
        data: LINZER,
      });
      expect(response.status()).toBe(201);
    },
  );

  test("Split by the nuts: two rows, each link opens its side, both nuts on the list", async ({
    page,
    request,
    createApiToken,
  }) => {
    await page.goto(`/group/new?recipe=${SLUG}`);
    await fillSignInForm(page);
    await expect(
      page.getByText("Selected: Classic Linzer Cookies"),
    ).toBeVisible();
    await markdownEditorReady(page, "description");

    /* The row offers the recipe's "X or Y" lines as Variations. */
    const nuts = page.getByLabel("Variation: almonds or pistachios", {
      exact: true,
    });
    await expect(nuts).toHaveCount(1);
    await expect(nuts).toHaveText("As written");
    const split = page.getByRole("button", {
      name: "Split by almonds or pistachios",
    });
    await expectHydrated(split);
    await split.click();
    await expect(page.getByTestId("group-item-row")).toHaveCount(2);
    await expect(nuts).toHaveText(["almonds", "pistachios"]);

    await page.getByLabel("Name", { exact: true }).fill("Cookie Swap");
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await page.waitForURL((url) => url.pathname === "/group/cookie-swap");

    /* The plan names each batch, and its link carries the pick. */
    const almonds = page.getByRole("link", {
      name: "Classic Linzer Cookies · almonds",
    });
    const pistachios = page.getByRole("link", {
      name: "Classic Linzer Cookies · pistachios",
    });
    await expect(almonds.first()).toHaveAttribute(
      "href",
      `/recipe/${SLUG}?pick=almonds`,
    );
    await expect(pistachios.first()).toHaveAttribute(
      "href",
      `/recipe/${SLUG}?pick=pistachios`,
    );

    /* The pistachio batch's page: the nut line on its side alone. */
    await pistachios.first().click();
    await page.waitForURL(/\?pick=pistachios/);
    const nutLine = page
      .getByRole("list", { name: "Ingredients" })
      .getByRole("listitem")
      .first();
    /* The line itself, not the "show “almonds or pistachios”" control
     * beside it, which names both sides. */
    await expect(nutLine).toContainText("(65g) pistachios*");
    await expect(nutLine).not.toContainText("(65g) almonds");
    /* "Show as written" takes the pick off again. */
    await nutLine.getByTestId("line-pick-as-written").click();
    await expect(nutLine).toContainText("(65g) almonds or pistachios");
    await expect(nutLine.getByTestId("line-pick-as-written")).toHaveCount(0);
    await expect(page).not.toHaveURL(/pick=/);

    await page.goto(`/recipe/${SLUG}?pick=almonds`);
    await expect(nutLine).toContainText("(65g) almonds*");
    await expect(nutLine).not.toContainText("(65g) almonds or");

    /* The plan on the shopping list: each batch's own nut. */
    const added = await request.post("/api/shopping", {
      headers: { authorization: `Bearer ${await createApiToken()}` },
      data: { group: "cookie-swap" },
    });
    expect(added.status()).toBe(200);
    await page.goto("/shopping");
    const list = page.getByTestId("shopping-list");
    await expect(list).toContainText("almonds");
    await expect(list).toContainText("pistachios");
    await expect(list).not.toContainText("almonds or pistachios");
  });
});
