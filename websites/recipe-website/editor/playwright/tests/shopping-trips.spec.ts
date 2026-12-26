import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectNoViolationsScrolled } from "../support/a11y";
import { fillSignInForm } from "../support/helpers";

/*
 * Buy now, buy Thursday (docs/shopping-trips.md): a dated plan's fish and
 * herbs wait for a second trip, on the same list, until that day comes. The
 * dates are counted from the browser's real today.
 */

const DAY = 86_400_000;
const NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** The browser's day, `n` on. */
async function dayOf(page: Page, n: number) {
  const today = await page.evaluate(() => {
    const now = new Date();
    return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  });
  const date = new Date(today + n * DAY);
  return {
    key: date.toISOString().slice(0, 10),
    name: NAMES[date.getUTCDay()],
  };
}

const panel = (page: Page) => page.getByTestId("shopping-trips");
const waiting = (page: Page) => page.getByTestId("shopping-later");

/** Signed in, with a two-dinner plan on the list: today and in five days. */
async function openWeek(page: Page, token: string) {
  await page.goto("/shopping");
  await fillSignInForm(page);
  await expect(
    page.getByRole("heading", { name: "Shopping list" }),
  ).toBeAttached();
  const post = async (url: string, data: object) => {
    const response = await page.request.post(url, {
      headers: { authorization: `Bearer ${token}` },
      data,
    });
    expect(response.ok(), `${url} ${await response.text()}`).toBe(true);
  };
  await post("/api/recipes", {
    name: "Baked Salmon",
    slug: "baked-salmon",
    ingredients: ["1 lb salmon fillets", "1/2 cup chopped parsley", "2 lemons"],
    instructions: [{ text: "Bake 15 minutes." }],
  });
  await post("/api/groups", {
    name: "Two Dinners",
    slug: "two-dinners",
    kind: "meal-plan",
    date: (await dayOf(page, 0)).key,
    items: [
      { recipe: "onion-soup", label: "Dinner", day: 1, meal: "dinner" },
      { recipe: "baked-salmon", label: "Dinner", day: 6, meal: "dinner" },
    ],
  });
  await post("/api/shopping", { group: "two-dinners" });
  await page.reload();
  await expect(page.getByTestId("shopping-page")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 30_000 },
  );
}

/** How far the page is wider than its window. */
const sideways = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );

test.describe("Two trips", () => {
  let token: string;
  test.beforeEach(
    async ({ resetData, initializeContentGit, createApiToken }) => {
      await resetData("shopping");
      await initializeContentGit();
      token = await createApiToken();
    },
  );

  test("a second trip is planned at home, and undone", async ({
    page,
    getContentGitLog,
  }) => {
    await openWeek(page, token);
    const go = await dayOf(page, 4);
    await expect(panel(page)).toContainText("Two trips?");
    await expect(panel(page).getByRole("checkbox")).toHaveCount(2);
    await expectNoViolationsScrolled(page);
    await panel(page).getByLabel("Go again on").selectOption(go.key);
    const commits = (await getContentGitLog()).length;
    await panel(page)
      .getByRole("button", { name: `Buy 2 things on ${go.name}` })
      .click();

    await expect(panel(page)).toContainText(`Second trip on ${go.name}`);
    await expect(panel(page).getByRole("heading")).toBeFocused();
    expect((await getContentGitLog()).length).toBe(commits + 1);
    await expect(page.getByTestId("shopping-counts")).toContainText(
      `2 on ${go.name}`,
    );
    await expect(waiting(page).getByTestId("shopping-row")).toHaveCount(2);
    await expect(waiting(page)).toContainText("salmon fillets");
    await expect(waiting(page)).not.toContainText("lemons");
    await expectNoViolationsScrolled(page);

    /* The parsley is on sale today. */
    await waiting(page)
      .getByRole("button", { name: /^Options for .*parsley/ })
      .click();
    await page.getByRole("button", { name: "Buy it on this trip" }).click();
    await expect(waiting(page).getByTestId("shopping-row")).toHaveCount(1);

    await page.reload();
    await expect(waiting(page).getByTestId("shopping-row")).toHaveCount(1);
    await panel(page).getByRole("button", { name: "Make it one trip" }).click();
    await expect(waiting(page)).toHaveCount(0);
    await expect(panel(page)).toContainText("Two trips?");
  });

  test("in the store the rest is folded away until its day @mobile", async ({
    page,
    context,
  }) => {
    await openWeek(page, token);
    const go = await dayOf(page, 4);
    await expect(page.getByTestId("shopping-page")).toHaveAttribute(
      "data-mode",
      "shop",
    );
    await page
      .getByRole("group", { name: "Mode" })
      .getByRole("button", { name: "Plan" })
      .click();
    await panel(page).getByLabel("Go again on").selectOption(go.key);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await panel(page)
      .getByRole("button", { name: `Buy 2 things on ${go.name}` })
      .click();
    await expect(panel(page)).toContainText(`Second trip on ${go.name}`);
    await page
      .getByRole("group", { name: "Mode" })
      .getByRole("button", { name: "Shop" })
      .click();

    const progress = page.getByTestId("shopping-progress");
    const total = Number(
      /0 of (\d+) ticked/i.exec(await progress.innerText())![1],
    );
    const fold = waiting(page).getByRole("button", {
      name: new RegExp(go.name),
    });
    await expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await fold.click();
    await expectNoViolationsScrolled(page);

    /* Good salmon today, and no signal in the shop: it joins this trip. */
    await context.setOffline(true);
    await waiting(page)
      .getByLabel("1 lb salmon fillets", { exact: true })
      .click();
    await expect(progress).toContainText(`1 of ${total + 1} ticked`);
    await expect(waiting(page).getByTestId("shopping-row")).toHaveCount(1);
    await context.setOffline(false);
    await expect
      .poll(
        async () => {
          const list = await (await page.request.get("/api/shopping")).json();
          return list.items.flatMap(
            (item: { text: string; checked?: true; buyOn?: string }) =>
              item.buyOn ? [[item.text, item.checked, item.buyOn]] : [],
          );
        },
        { timeout: 20_000 },
      )
      .toEqual([
        ["1 lb salmon fillets", true, go.key],
        ["1/2 cup chopped parsley", undefined, go.key],
      ]);
  });
});
