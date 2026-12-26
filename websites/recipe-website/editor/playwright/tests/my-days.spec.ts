import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/*
 * 58e2: Settings › My days — what a whole-day plan from the curator starts
 * from when its ask doesn't say. It starts at the planner's own defaults,
 * refuses a target that names no nutrient, saves and loads what you set,
 * and goes back to the defaults (which the test leaves it at). 59c: its
 * targets as musts (off by default) and the 2,000 kcal default (on). 60a:
 * how many meals one cook feeds (3 by default), saved and kept.
 */

test.describe("My days", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("three-recipes");
  });

  test("save and load; a target with no nutrient is refused; back to the defaults", async ({
    page,
  }) => {
    await page.goto("/");
    await signIn(page);
    await page.goto("/settings/my-days");
    const form = page.getByTestId("my-days-form");
    const save = form.getByRole("button", { name: "Save" });
    await expectHydrated(save);
    await expect(
      page.getByRole("link", { name: "My days" }).first(),
    ).toHaveAttribute("aria-current", "page");
    await expect(form).toContainText("Nothing saved yet");
    const meal = (name: string) => form.getByRole("checkbox", { name });
    await expect(meal("Breakfast")).toBeChecked();
    await expect(meal("Brunch")).not.toBeChecked();
    await expect(form.getByLabel("People", { exact: true })).toHaveValue("1");
    const targetsMust = form.getByRole("checkbox", {
      name: "Hold these targets as musts",
    });
    const calorieDefault = form.getByRole("checkbox", {
      name: "Aim for about 2,000 kcal a day when nothing says",
    });
    await expect(targetsMust).not.toBeChecked();
    await expect(calorieDefault).toBeChecked();
    const perCook = form.getByRole("group", { name: "One cook feeds up to" });
    const cookMeals = (name: string) =>
      perCook.getByRole("radio", { name, exact: true });
    await expect(cookMeals("3 meals (the default)")).toBeChecked();
    await expect(cookMeals("2 meals")).not.toBeChecked();
    await expect(cookMeals("4 meals")).not.toBeChecked();
    await expect(save).toBeDisabled();
    await expectNoViolations(page);

    /* Your days: no breakfast or snack, a meal of your own, for 2. */
    await meal("Breakfast").click();
    await meal("Snack").click();
    await form
      .getByLabel("Other meals (your own names, with commas)")
      .fill("pre-workout");
    await form.getByLabel("People", { exact: true }).fill("2");
    const targets = form.getByLabel("Daily targets");
    await targets.fill("vegetarian");
    await save.click();
    await expect(page.getByTestId("my-days-status")).toContainText(
      "names no nutrient",
    );
    await targets.fill("about 2,000 calories a day\nat least 120 g protein");
    await form.getByLabel("Leftovers keep for (days)").fill("3");
    await form.getByLabel("Cooks a week (blank: no limit)").fill("4");
    await targetsMust.click();
    await calorieDefault.click();
    await cookMeals("2 meals").check();
    await save.click();
    await expect(page.getByTestId("my-days-status")).toHaveText(
      "Saved: lunch, dinner, pre-workout; for 2; 2 daily targets.",
    );
    await expect(save).toBeDisabled();
    /* Scrolled down here, so the pinned masthead half covers whichever
     * Settings row is under its edge: target size is judged with the chrome
     * released, as `accessibility.spec.ts` does. */
    await expectNoViolations(page, { disable: ["target-size"] });
    await page.evaluate(() => {
      document.documentElement.dataset.stickyChrome = "off";
    });
    await expectNoViolations(page, { only: ["target-size"] });
    await page.evaluate(() => {
      delete document.documentElement.dataset.stickyChrome;
    });

    /* Kept across a reload. */
    await page.reload();
    await expectHydrated(form.getByRole("button", { name: "Save" }));
    await expect(meal("Breakfast")).not.toBeChecked();
    await expect(meal("Lunch")).toBeChecked();
    await expect(meal("Snack")).not.toBeChecked();
    await expect(
      form.getByLabel("Other meals (your own names, with commas)"),
    ).toHaveValue("pre-workout");
    await expect(form.getByLabel("People", { exact: true })).toHaveValue("2");
    await expect(form.getByLabel("Daily targets")).toHaveValue(
      "about 2,000 calories a day\nat least 120 g protein",
    );
    await expect(form.getByLabel("Leftovers keep for (days)")).toHaveValue("3");
    await expect(form.getByLabel("Cooks a week (blank: no limit)")).toHaveValue(
      "4",
    );
    await expect(targetsMust).toBeChecked();
    await expect(calorieDefault).not.toBeChecked();
    await expect(cookMeals("2 meals")).toBeChecked();
    await expect(cookMeals("3 meals (the default)")).not.toBeChecked();

    /* Back to the defaults, kept too. */
    await form.getByRole("button", { name: "Use the defaults" }).click();
    await expect(page.getByTestId("my-days-status")).toHaveText(
      "Back to the defaults: nothing of yours is saved.",
    );
    await expect(meal("Breakfast")).toBeChecked();
    await page.reload();
    await expectHydrated(form.getByRole("button", { name: "Save" }));
    await expect(form).toContainText("Nothing saved yet");
    await expect(form.getByLabel("People", { exact: true })).toHaveValue("1");
    await expect(targetsMust).not.toBeChecked();
    await expect(calorieDefault).toBeChecked();
    await expect(cookMeals("3 meals (the default)")).toBeChecked();
  });

  test("your usual week: a line a weekday, how each is read, kept and cleared", async ({
    page,
  }) => {
    await page.goto("/");
    await signIn(page);
    await page.goto("/settings/my-days");
    const form = page.getByTestId("usual-week-form");
    const save = form.getByRole("button", { name: "Save your week" });
    await expectHydrated(save);
    await expect(save).toBeDisabled();
    const line = (day: string) => form.getByLabel(day, { exact: true });
    const status = page.getByTestId("usual-week-status");

    await line("Tuesday").fill("something");
    await expect(page.getByTestId("usual-week-said-tue")).toHaveText(
      "I can't tell what dinner this is.",
    );
    await save.click();
    await expect(status).toContainText("Tuesday: “something”");

    await line("Tuesday").fill("Tacos");
    await line("Wednesday").fill("30 minutes or less");
    await line("Saturday").fill("Eating out");
    await expect(page.getByTestId("usual-week-said-sat")).toHaveText(
      "Read as eating out, so nothing to cook.",
    );
    await save.click();
    await expect(status).toHaveText("Saved: 3 nights of your week.");
    await expect(save).toBeDisabled();
    /* The book here has no tacos, and says so once saved. */
    await expect(page.getByTestId("usual-week-said-tue")).toContainText(
      "None of your recipes fits it yet.",
    );
    await expectNoViolations(page, { disable: ["target-size"] });

    await page.reload();
    await expectHydrated(save);
    await expect(line("Tuesday")).toHaveValue("Tacos");
    await expect(line("Saturday")).toHaveValue("Eating out");
    await expect(line("Monday")).toHaveValue("");

    for (const day of ["Tuesday", "Wednesday", "Saturday"]) {
      await line(day).fill("");
    }
    await save.click();
    await expect(status).toHaveText("Saved: no night has a usual dinner.");
  });
});
