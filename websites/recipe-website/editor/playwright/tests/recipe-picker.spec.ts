import { test, expect } from "../support/test";
import { expectNoViolations } from "../support/a11y";
import { fillSignInForm } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { snapshotPage } from "../support/visual";

/*
 * The window a featured recipe or a plan picks a recipe from. It had lost its
 * background to a colour name no theme has, and had no way out on screen.
 */

test.describe("The recipe picker on a phone @mobile", () => {
  test.beforeEach(async ({ page, resetData }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await resetData("shopping");
    await page.goto("/featured-recipe/new");
    await fillSignInForm(page);
  });

  test("it can be read, and closed from anywhere in the list", async ({
    page,
  }) => {
    const trigger = page.getByRole("button", { name: "Select Recipe" });
    await expectHydrated(trigger);
    await trigger.click();
    const picker = page.getByRole("dialog", { name: "Select a recipe" });
    await expect(picker.getByRole("listitem").first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(picker.getByLabel("Search recipes")).toBeFocused();

    /* A window of its own: solid, with the page showing on both sides. */
    const [own, behind] = await picker.evaluate((each) =>
      [each, document.body].map((of) => getComputedStyle(of).backgroundColor),
    );
    expect(own).toBe(behind);
    expect(own).not.toBe("rgba(0, 0, 0, 0)");
    const box = (await picker.boundingBox())!;
    const wide = page.viewportSize()!.width;
    expect(box.x).toBeGreaterThanOrEqual(8);
    expect(box.x + box.width).toBeLessThanOrEqual(wide - 8);
    await expectNoViolations(page, { include: ["[role=dialog]"] });
    await snapshotPage(page, "recipe-picker.png", { fullPage: false });

    const close = picker.getByRole("button", { name: "Close", exact: true });
    const before = (await close.boundingBox())!;
    expect(before.width).toBeGreaterThanOrEqual(44);
    expect(before.height).toBeGreaterThanOrEqual(44);
    const results = page.getByTestId("recipe-picker-results");
    await results.evaluate((each) => each.scrollTo(0, each.scrollHeight));
    expect(await results.evaluate((each) => each.scrollTop)).toBeGreaterThan(
      50,
    );
    expect(await close.boundingBox()).toEqual(before);

    await close.click();
    await expect(picker).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});
