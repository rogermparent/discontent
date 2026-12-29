import { test, expect } from "@playwright/test";
import { expectNoViolations } from "../support/a11y";
import { expectHydrated } from "../support/hydration";

/*
 * A shopping list sent as a link: made on the public site's `/shopping`, and
 * opened on another phone (a fresh context) with nothing of the site on it.
 */
test.use({ viewport: { width: 393, height: 852 } });

test.describe("A shopping list as a link", () => {
  test("opens on another phone, is ticked there, and is all that phone gets", async ({
    page,
    context,
    browser,
  }) => {
    await context.addInitScript(() => {
      /* No share sheet, so the button copies; the copy is kept to read. */
      Object.defineProperty(navigator, "share", { value: undefined });
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text: string) => {
            document.documentElement.dataset.copied = text;
          },
        },
      });
    });
    await page.goto("/shopping");
    const add = page.getByTestId("shopping-add");
    await expectHydrated(add);
    for (const line of ["4 lemons", "2 onions"]) {
      await add.fill(line);
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect(add).toHaveValue("");
    }
    await page.getByRole("button", { name: "Copy a link to tick" }).click();
    await expect(page.getByText("Link copied.")).toBeVisible();
    const url = (await page.locator("html").getAttribute("data-copied"))!;
    expect(new URL(url).pathname).toBe("/list");

    const theirs = await browser.newContext({
      viewport: { width: 393, height: 852 },
    });
    const asked: string[] = [];
    theirs.on("request", (request) =>
      asked.push(new URL(request.url()).pathname),
    );
    const phone = await theirs.newPage();
    await phone.goto(url);
    await expect(phone.getByText("2 things to buy")).toBeVisible();
    await phone.getByLabel("4 lemons").check();
    await expect(phone.getByText("1 of 2 left")).toBeVisible();
    await expectNoViolations(phone);

    await phone.reload();
    await expect(phone.getByLabel("4 lemons")).toBeChecked();
    await expect(phone.getByLabel("2 onions")).not.toBeChecked();
    await expect(phone.getByRole("link")).toHaveCount(0);
    expect(new Set(asked.filter((path) => path !== "/favicon.ico"))).toEqual(
      new Set(["/list", "/list/list.js"]),
    );
    await theirs.close();
  });

  test("a link with nothing on it says so", async ({ page }) => {
    await page.goto("/list");
    await expect(page.getByText(/nothing on this link/)).toBeVisible();
    await expectNoViolations(page);
  });
});
