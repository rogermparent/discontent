import { test, expect, type Page } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { expectMode, expectNoViolations, type Mode } from "../support/a11y";

/*
 * Prep groups (docs/prep-groups.md): name a step's ingredients on a phone,
 * then see every group up front, on the page and in the cook view. The recipe
 * is written through the API, so no shared fixture's counts move.
 */

const SLUG = "blueberry-muffins";
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const MUFFINS = {
  name: "Blueberry Muffins",
  slug: SLUG,
  ingredients: [
    "2 cups (240 g) all-purpose flour",
    "2 teaspoons baking powder",
    "1/2 teaspoon salt",
    "1/2 cup (100 g) sugar, divided",
    "2 large eggs",
    "1/2 cup (120 ml) buttermilk",
    "1/4 cup (60 ml) vegetable oil",
    "1 cup (150 g) blueberries",
  ],
  instructions: [
    {
      text: "In a large bowl, whisk the flour, baking powder, salt and half the sugar.",
    },
    { text: "In a jug, beat the eggs, buttermilk and vegetable oil." },
    { text: "Pour the jug into the bowl and fold in the blueberries." },
    { text: "Scatter the rest of the sugar on top and bake for 20 minutes." },
  ],
};

const toggle = (page: Page) => page.getByTestId("prep-toggle");
const group = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });
const picture = async (page: Page, name: string) =>
  test.info().attach(name, {
    body: await page.screenshot(),
    contentType: "image/png",
  });
/*
 * Scrolled down here, so the pinned masthead and tab bar cover whatever
 * straddles their edges: target size is judged with the chrome released, as
 * `my-days.spec.ts` does.
 */
const sweep = async (page: Page) => {
  await expectNoViolations(page, { disable: ["target-size"] });
  await page.evaluate(() => {
    document.documentElement.dataset.stickyChrome = "off";
  });
  await expectNoViolations(page, { only: ["target-size"] });
  await page.evaluate(() => {
    delete document.documentElement.dataset.stickyChrome;
  });
};

test.describe("Prep groups", () => {
  test.beforeEach(async ({ resetData, request, createApiToken }) => {
    await resetData("two-pages");
    const response = await request.post("/api/recipes", {
      headers: { authorization: `Bearer ${await createApiToken()}` },
      data: MUFFINS,
    });
    expect(response.status()).toBe(201);
  });

  test("named on a phone, then weighed out before the first step", async ({
    page,
    request,
  }) => {
    await page.setViewportSize(PHONE);
    await page.emulateMedia({ colorScheme: "light" });

    /* Nobody grouped it: the page is as it was. */
    await page.goto(`/recipe/${SLUG}`);
    await expect(page.locator("#step-1")).toBeVisible();
    await expect(toggle(page)).toHaveCount(0);

    await page.goto(`/recipe/${SLUG}/edit`);
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");
    const name = page.getByRole("button", {
      name: "Name this group, step 1",
      exact: true,
    });
    await expectHydrated(name);
    await name.click();
    const field = page.getByRole("combobox", { name: "Group name, step 1" });
    await expect(field).toBeFocused();
    await expect(
      page.getByRole("combobox", {
        name: "What it goes into, or a note, step 1",
      }),
    ).toHaveValue("large bowl");
    await field.fill("Dry mix");
    await page.getByRole("button", { name: "Name this group, step 2" }).click();
    await page
      .getByRole("combobox", { name: "Group name, step 2" })
      .fill("Wet mix");
    /* Enter goes on to the note; it saves nothing. */
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}/edit$`));

    /* Two groups on one step: a tap moves an ingredient. */
    await page
      .getByRole("button", { name: "Add another group to step 2" })
      .click();
    await page
      .getByRole("combobox", { name: "Group name, group 2 of step 2" })
      .fill("Oil");
    await page
      .getByRole("button", { name: "Move vegetable oil to Oil" })
      .click();
    await picture(page, "editor-phone");
    await sweep(page);
    await page.setViewportSize(DESKTOP);
    await picture(page, "editor-desktop");
    await page.setViewportSize(PHONE);

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`), {
      timeout: 15_000,
    });
    const saved = await (await request.get(`/api/recipe/${SLUG}`)).json();
    expect(
      saved.instructions.map(({ prep }: { prep?: unknown }) => prep),
    ).toEqual([
      [{ name: "Dry mix", note: "large bowl" }],
      [
        { name: "Wet mix", note: "jug" },
        { name: "Oil", uses: [expect.any(String)] },
      ],
      undefined,
      undefined,
    ]);

    /* The list up front. */
    await expectHydrated(toggle(page));
    await toggle(page).click();
    await expect(page.getByTestId("prep-group")).toHaveCount(5);
    const dry = group(page, "Dry mix");
    await expect(dry).toContainText("large bowl");
    await expect(dry.getByRole("listitem")).toHaveCount(4);
    await expect(dry.getByRole("listitem").nth(3)).toContainText(
      "some is for step 4",
    );
    await expect(group(page, "For step 3")).toContainText("blueberries");

    /* The bowl's running weight: the split sugar is left out, and said to be. */
    const bowl = dry.getByTestId("bowl-weight");
    await expect(page.getByTestId("weigh-hint")).toBeVisible();
    await expect(bowl).toHaveCount(4);
    await expect(bowl.nth(0)).toContainText("Add 240 g");
    await expect(bowl.nth(1)).toContainText("≈ 248 g");
    await expect(bowl.nth(3)).toContainText("Only some goes in");
    await expect(bowl.nth(3)).toContainText("+ sugar");
    await expect(
      group(page, "For step 3").getByTestId("bowl-weight"),
    ).toHaveCount(0);

    /* It scales, and a group measured out says so. */
    await page.getByRole("button", { name: "2× (Double batch)" }).click();
    await expect(dry.getByRole("listitem").first()).toContainText(
      "4 cups (480 g)",
    );
    await expect(bowl.nth(0)).toContainText("Add 480 g");
    for (const box of await dry.getByRole("checkbox").all()) await box.click();
    await expect(dry.getByTestId("prep-done")).toBeVisible();
    await dry.scrollIntoViewIfNeeded();
    await picture(page, "groups-phone");
    await sweep(page);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await page.setViewportSize(DESKTOP);
    await picture(page, "groups-desktop");
    await page.setViewportSize(PHONE);

    /* Kept on this device, and the same ticks where the step comes up. */
    await page.reload();
    await expect(dry.getByTestId("prep-done")).toBeVisible();
    const cook = page.getByRole("button", { name: "Cook view" });
    await expectHydrated(cook);
    await cook.click();
    const view = page.getByRole("dialog", {
      name: "Cook view: Blueberry Muffins",
    });
    await expect(view.getByTestId("cook-step-prep")).toHaveText(
      /Dry mix\s*large bowl\s*ready/,
    );
    await picture(page, "cook-view-phone");
    await view.getByRole("button", { name: "All steps" }).click();
    await expect(
      view.getByRole("region", { name: "Wet mix", exact: true }),
    ).toContainText("jug");

    /*
     * The ticked lines read as well as the others, in light and in dark. Only
     * the view is swept: the page under it is scrolled to where the ticks were.
     */
    const measured = view.getByRole("region", { name: "Dry mix", exact: true });
    const readable = async (mode: Mode) => {
      await expectMode(page, mode);
      await expect(measured.getByTestId("prep-done")).toBeVisible();
      await expectNoViolations(page, {
        include: ['[data-testid="focus-view"]'],
      });
      await picture(page, `cook-view-groups-${mode}`);
    };
    await readable("light");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
    await expectHydrated(cook);
    await cook.click();
    await readable("dark");
  });
});
