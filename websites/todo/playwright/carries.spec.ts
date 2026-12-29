import { expect, test } from "@playwright/test";
import { box, signedIn } from "./as-ada";

/* Out of reach needs the service worker, and so a build. */
test.skip(!process.env.PLAYWRIGHT_BUILD, "Only on a build");

test("laundry with two timers, a day it comes round and a tag", async ({
  browser,
}) => {
  const { page, context } = await signedIn(browser);
  await page.getByRole("button", { name: /^New list/ }).click();
  await page.getByLabel("Name").fill("Wash day");
  await page.getByRole("button", { name: "Start it" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Wash day" }),
  ).toBeVisible();

  await page
    .getByLabel("Add a todo")
    .fill("Laundry today every week washer:1h15m dryer:55m #chores");
  const quick = page.getByTestId("quick");
  await expect(quick.getByRole("button")).toHaveCount(5);
  await expect(quick).toContainText("Repeats every week");
  await page.keyboard.press("Enter");
  const laundry = page
    .getByTestId("todo")
    .filter({ has: box(page, "Laundry") });
  await expect(laundry).toContainText("#chores");
  await expect(laundry).toContainText("Today");

  /* A deadline from its own page. */
  await laundry.getByRole("button", { name: /^Laundry/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Deadline", exact: true }).click();
  await sheet.getByLabel("Deadline, the time").fill("17:00");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(laundry).toContainText("Due today 5 PM");
  await expect(page.getByTestId("moment")).toContainText("set the deadline");

  await laundry.getByRole("button", { name: /^Start Washer/ }).click();
  await expect(laundry.getByRole("timer")).toContainText("1:14:");

  await page.getByRole("link", { name: "All lists" }).click();
  await page.getByRole("link", { name: /^Agenda/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Agenda");
  const today = page.getByRole("region", { name: /^Today, / });
  await expect(today).toContainText("Wash day");

  /* Kept a moment after the page has settled, and then out of reach. */
  await expect
    .poll(() =>
      page.evaluate(async () =>
        Boolean(await (await caches.open("todo-page")).match("/kept")),
      ),
    )
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(today).toContainText("Wash day");
  /* Done for this week: it stays, at its next date. */
  await box(page, "Laundry").click();
  await expect(page.getByText(/“Laundry” is done\. Next: /)).toBeVisible();
  await expect(today).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Later" })).toContainText(
    "Laundry",
  );
  await context.setOffline(false);
  await expect(page.getByTestId("copy-bar")).toHaveCount(0, {
    timeout: 20_000,
  });

  await page.getByRole("link", { name: "All lists" }).click();
  await page.getByRole("link", { name: /^Wash day/ }).click();
  await expect(box(page, "Laundry")).not.toBeChecked();
  await expect(laundry.getByRole("timer")).toHaveCount(0);
  await expect(page.getByTestId("moment")).toContainText("did “Laundry”, next");
  await context.close();
});
