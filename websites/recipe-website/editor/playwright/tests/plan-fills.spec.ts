import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";

/*
 * 65k2: a recipe's fill-in and a plan that fills it — Roger's example,
 * Classic Linzer Cookies as an "almond + raspberry" batch and a
 * "pistachio + apricot" batch. The jam line's flavour is made a fill-in on
 * the edit page ("Make a fill-in" in the row's menu), saved beside the line;
 * the plan (written through the API) names each batch and links with its
 * pick and fill; the pistachio + apricot link opens the recipe with the
 * apricot jam filled in the line and in the step that names the jam's
 * flavour, marked "from the plan"; and the plan's shopping list holds both
 * jams.
 */

const SLUG = "classic-linzer-cookies";
const NUTS = "almonds-or-pistachios";
const JAM_LINE =
  '<Multiplyable baseNumber="1/2" /> cup (about <Multiplyable baseNumber="150" />g) seedless raspberry jam';

const LINZER = {
  name: "Classic Linzer Cookies",
  slug: SLUG,
  ingredients: [
    '<Multiplyable baseNumber="2/3" /> cup (<Multiplyable baseNumber="65" />g) almonds or pistachios*',
    '<Multiplyable baseNumber="2 1/2" /> cups (<Multiplyable baseNumber="313" />g) all-purpose flour (spooned & leveled), plus more for rolling out',
    JAM_LINE,
  ],
  instructions: [
    { text: "Pulse the nuts into a fine crumb." },
    {
      text: "Spread 1/2 teaspoon of raspberry jam on each whole cookie, then top with a donut cookie.",
    },
    { text: "Dust with sugar; the jam shows through the window." },
  ],
};

/* The wait for the recipe page after Save (dev mode compiles it first). */
const SAVE_WAIT = 45_000;

test.describe("A plan that fills in a recipe's blank (65k2)", () => {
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

  test("almond + raspberry and pistachio + apricot: the fill-in made, each batch's page, both jams on the list", async ({
    page,
    request,
    createApiToken,
  }) => {
    test.slow();
    const token = await createApiToken();

    /* The edit page: the jam's flavour made a fill-in, "jam". */
    await page.goto(`/recipe/${SLUG}/edit`);
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");
    await page.getByRole("button", { name: "Ingredient 3 actions" }).click();
    await page.getByRole("button", { name: "Make a fill-in" }).click();
    const making = page.getByTestId("ingredient-fill-in-form");
    await making.getByLabel("Words").fill("raspberry");
    await making.getByLabel("Name").fill("jam");
    await making.getByRole("button", { name: "Make the fill-in" }).click();
    await expect(page.getByTestId("ingredient-fill-ins")).toContainText(
      "Fill-in jam: raspberry",
    );
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`), {
      timeout: SAVE_WAIT,
    });
    const stored = await (await request.get(`/api/recipe/${SLUG}`)).json();
    /* Beside the line, which reads as written. */
    expect(stored.ingredients[2]).toEqual({
      ingredient: JAM_LINE,
      fills: [{ name: "jam", words: "raspberry" }],
    });

    /* Roger's two batches. */
    const made = await request.post("/api/groups", {
      headers: { authorization: `Bearer ${token}` },
      data: {
        name: "Cookie Swap",
        slug: "cookie-swap",
        items: [
          {
            recipe: SLUG,
            variation: {
              picks: { [NUTS]: "almonds" },
              label: "almond + raspberry",
            },
          },
          {
            recipe: SLUG,
            variation: {
              picks: { [NUTS]: "pistachios" },
              fills: { jam: "apricot" },
              label: "pistachio + apricot",
            },
          },
        ],
      },
    });
    expect(made.status()).toBe(201);

    await page.goto("/group/cookie-swap");
    const almond = page.getByRole("link", {
      name: "Classic Linzer Cookies · almond + raspberry",
    });
    const apricot = page.getByRole("link", {
      name: "Classic Linzer Cookies · pistachio + apricot",
    });
    await expect(almond.first()).toHaveAttribute(
      "href",
      `/recipe/${SLUG}?pick=almonds`,
    );
    await expect(apricot.first()).toHaveAttribute(
      "href",
      `/recipe/${SLUG}?pick=pistachios&fill=jam%3Aapricot`,
    );

    /* The pistachio + apricot batch: the jam filled in, from the plan. */
    await apricot.first().click();
    await page.waitForURL(/fill=jam/);
    const lines = page
      .getByRole("list", { name: "Ingredients" })
      .getByRole("listitem");
    await expect(lines.nth(0)).toContainText("(65g) pistachios*");
    const jam = lines.nth(2);
    await expect(jam).toContainText("seedless apricot jam");
    await expect(jam.getByTestId("line-fill-as-written")).toHaveText(
      "from the plan · show “raspberry”",
    );
    /* The step that names the flavour, word for word; not "the jam". */
    const spread = page
      .locator("li")
      .filter({ hasText: "on each whole cookie" })
      .last();
    await expect(spread).toContainText("apricot jam on each whole cookie");
    await expect(
      page.locator("li").filter({ hasText: "shows through the window" }).last(),
    ).toContainText("the jam shows through the window");
    /* "Show as written" puts the raspberry back, and the address with it. */
    await jam.getByTestId("line-fill-as-written").click();
    await expect(jam).toContainText("seedless raspberry jam");
    await expect(page).not.toHaveURL(/fill=/);

    /* The almond + raspberry batch: as written, nothing marked. */
    await page.goto(`/recipe/${SLUG}?pick=almonds`);
    await expect(lines.nth(0)).toContainText("(65g) almonds*");
    await expect(lines.nth(2)).toContainText("seedless raspberry jam");
    await expect(page.getByTestId("line-fill-as-written")).toHaveCount(0);

    /* The plan on the shopping list: each batch's own jam. */
    const added = await request.post("/api/shopping", {
      headers: { authorization: `Bearer ${token}` },
      data: { group: "cookie-swap" },
    });
    expect(added.status()).toBe(200);
    await page.goto("/shopping");
    const list = page.getByTestId("shopping-list");
    await expect(list).toContainText("raspberry jam");
    await expect(list).toContainText("apricot jam");
  });
});
