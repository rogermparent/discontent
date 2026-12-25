import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectNoViolations } from "../support/a11y";
import { fillSignInForm } from "../support/helpers";

/*
 * Your usuals (docs/shopping-usuals.md): made on Plan, kept in the content
 * repository, added with one tap, and left out once bought this week.
 */

const panel = (page: Page) => page.getByTestId("shopping-usuals");

test("usuals are kept, added with one tap, and not again the week they were bought @mobile", async ({
  page,
  resetData,
  initializeContentGit,
  getContentGitLog,
}) => {
  await resetData("shopping");
  await initializeContentGit();
  await page.goto("/shopping");
  await fillSignInForm(page);
  const shopping = page.getByTestId("shopping-page");
  const ready = () =>
    expect(shopping).toHaveAttribute("data-ready", "true", {
      timeout: 30_000,
    });
  await ready();
  await page
    .getByRole("group", { name: "Mode" })
    .getByRole("button", { name: "Plan" })
    .click();

  await expect(panel(page)).toContainText("What you buy most weeks");
  for (const line of ["1 gallon milk", "sandwich bread"]) {
    const details = panel(page).getByText("Change your usuals");
    if (
      (await details.count()) > 0 &&
      !(await panel(page).getByLabel("A new usual").isVisible())
    ) {
      await details.click();
    }
    await panel(page).getByLabel("A new usual").fill(line);
    await panel(page).getByRole("button", { name: "Make it a usual" }).click();
    await expect(panel(page).getByRole("status")).toHaveText(
      `${line} is a usual now.`,
    );
  }
  expect((await getContentGitLog()).slice(0, 2)).toEqual([
    "Update shopping usuals: +sandwich bread",
    "Update shopping usuals: +milk",
  ]);
  await expectNoViolations(page);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);

  await panel(page).getByRole("button", { name: "Add 2 to the list" }).click();
  await expect(panel(page)).toContainText(
    "On the list already: 1 gallon milk and sandwich bread.",
  );
  await expect(panel(page).getByRole("heading")).toBeFocused();
  const stored = async () =>
    (await (await page.request.get("/api/shopping")).json()).items.map(
      ({ text }: { text: string }) => text,
    );
  await expect
    .poll(stored, { timeout: 15_000 })
    .toEqual(["1 gallon milk", "sandwich bread"]);

  /* Milk is bought, and cleared. */
  for (const [method, url, data] of [
    ["patch", "/api/shopping", { names: ["milk"] }],
    ["delete", "/api/shopping?scope=checked", undefined],
  ] as const) {
    const answer = await page.request[method](url, { data });
    expect(answer.ok()).toBe(true);
  }
  await page.reload();
  await ready();
  await expect(panel(page)).toContainText("bought this week");
  await expect(
    panel(page).getByRole("checkbox", { name: /1 gallon milk/ }),
  ).not.toBeChecked();
  await expect(
    panel(page).getByRole("button", { name: "Add 0 to the list" }),
  ).toBeDisabled();
});
