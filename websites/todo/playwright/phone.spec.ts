import { expect, test } from "@playwright/test";
import { APP, box, signedIn, signIn } from "./as-ada";

/* What a page keeps needs a build: `next dev` has other files each time. */
test.skip(!process.env.PLAYWRIGHT_BUILD, "Only on a build");

test("a list sent before signing in is still there after", async ({ page }) => {
  await page.goto(`${APP}/bring#t=Bakery&i=Rye+bread&n=1`);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await signIn(page);
  await expect(page.getByText("Rye bread")).toBeVisible();
  await page.getByRole("button", { name: "Add to my lists" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Bakery" }),
  ).toBeVisible();
  await expect(page.getByTestId("moment")).toContainText("Ada");
});

test("out of reach, the lists open, take changes, and send them later", async ({
  browser,
}) => {
  const { page, context } = await signedIn(browser);
  await page.getByRole("link", { name: /^Farm stand/ }).click();
  await expect(box(page, "Peaches")).toBeVisible();
  /* Kept a moment after the page has settled. */
  await expect
    .poll(() =>
      page.evaluate(async () =>
        Boolean(await (await caches.open("todo-page")).match("/kept")),
      ),
    )
    .toBe(true);

  await context.setOffline(true);
  await box(page, "Peaches").click();
  await expect(page.getByTestId("copy-bar")).toContainText(
    "1 change waits on this device",
    { timeout: 15_000 },
  );

  /* Closed and opened again, in the shop. */
  await page.reload();
  await expect(box(page, "Peaches")).toBeChecked();
  await page.getByLabel("Add a todo").fill("Honey");
  await page.keyboard.press("Enter");
  await box(page, "Honey").click();
  await expect(page.getByTestId("copy-bar")).toContainText(
    "3 changes wait on this device",
  );
  /* All of it is there, the history too, and the other pages. */
  await page.getByLabel("Go back in time").focus();
  await page.keyboard.press("Home");
  await expect(page.getByText("Nothing on it then.")).toBeVisible();
  await page.getByRole("link", { name: "All lists" }).click();
  await expect(page.getByRole("link", { name: /^Farm stand/ })).toContainText(
    "2 of 4 done",
  );

  await context.setOffline(false);
  await expect(page.getByTestId("copy-bar")).toHaveCount(0, {
    timeout: 20_000,
  });
  await page.getByRole("link", { name: /^Farm stand/ }).click();
  await expect(box(page, "Honey")).toBeChecked();
  await expect(page.getByTestId("moment")).toContainText("Ada ticked “Honey”");
  await expect(page.getByTestId("todo")).toHaveCount(4);
  await context.close();
});

test("a change on one device shows on the other", async ({ browser }) => {
  const { page, context } = await signedIn(browser);
  await page.getByRole("link", { name: /^Farm stand/ }).click();
  const { page: laptop, context: other } = await signedIn(browser);
  await laptop.getByRole("link", { name: /^Farm stand/ }).click();
  await box(laptop, "Eggs").click();
  await expect(box(laptop, "Eggs")).toBeChecked();
  await page.bringToFront();
  await expect(box(page, "Eggs")).toBeChecked({ timeout: 10_000 });
  await other.close();
  await context.close();
});

test("signing out takes the kept lists off the device", async ({ page }) => {
  await page.goto(APP);
  await signIn(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect
    .poll(() => page.evaluate(async () => (await caches.keys()).length))
    .toBe(0);
  await page.goto(APP);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
