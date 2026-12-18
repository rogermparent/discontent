import { test, expect, type Page } from "@playwright/test";
import { expectHydrated } from "../support/hydration";
import { expectMode, expectNoViolations } from "../support/a11y";
import { waitForWorker } from "./support";

/**
 * 67b: Suggestions on the read-only export, with no model — a week of
 * dinners picked from the recipes' tags, times and lines, with Swap,
 * Shuffle and Add all to a list, kept over a reload and working offline.
 *
 * The fixture's dinners (`export-pwa`): two fish (salmon, scampi), three
 * vegetarian, two chicken, beans, soups; plus cookies, pancakes and drinks
 * a week never picks.
 */

const NOT_DINNERS = [
  "chocolate-chip-cookies",
  "buttermilk-pancakes",
  "lemonade",
  "simple-syrup",
  "salt-brine",
];

function picks(page: Page) {
  return page.getByTestId("suggest-set").getByTestId("suggest-pick");
}

async function pickSlugs(page: Page): Promise<string[]> {
  return picks(page).evaluateAll((rows) =>
    rows.map((row) => row.getAttribute("data-slug") ?? ""),
  );
}

async function openSuggest(page: Page) {
  await page.goto("/suggest");
  await expect(page.getByTestId("suggest-set")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await expectHydrated(page.getByRole("button", { name: "Shuffle" }));
}

async function setMode(page: Page, mode: "light" | "dark") {
  await page.addInitScript((value) => {
    localStorage.setItem("theme", value);
  }, mode);
}

test.describe("Suggestions without a model (67b)", () => {
  test("a week of dinners: picks with a why, kinds as quotas, Swap and Shuffle", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(
      page.getByRole("contentinfo").getByRole("link", { name: "Suggestions" }),
    ).toHaveAttribute("href", "/suggest");

    await openSuggest(page);
    await expect(picks(page)).toHaveCount(5);
    const first = await pickSlugs(page);
    expect(new Set(first).size).toBe(5);
    for (const slug of NOT_DINNERS) expect(first).not.toContain(slug);

    /* Fish twice: both fish, each saying so. */
    await page.getByRole("button", { name: "fish twice" }).click();
    const fish = picks(page).filter({ hasText: "fish twice" });
    await expect(fish).toHaveCount(2);
    expect(
      (
        await fish.evaluateAll((rows) =>
          rows.map((row) => row.getAttribute("data-slug")),
        )
      ).sort(),
    ).toEqual(["lemon-garlic-salmon", "shrimp-scampi"]);
    await expect(page.getByTestId("suggest-report")).toContainText(
      "fish twice: 2 of 2",
    );

    /* A fish's Swap keeps to fish: the book has no third. */
    const fishName = (await fish.first().getByRole("link").textContent())!;
    await fish
      .first()
      .getByRole("button", { name: `Swap ${fishName}` })
      .click();
    await expect(page.getByTestId("suggest-said")).toHaveText(
      `Nothing else fits in place of ${fishName}.`,
    );

    /* Another pick's Swap: a new dinner in its place, the rest kept. */
    const before = await pickSlugs(page);
    const other = before.findIndex(
      (slug) => slug !== "lemon-garlic-salmon" && slug !== "shrimp-scampi",
    );
    await picks(page)
      .nth(other)
      .getByRole("button", { name: /^Swap / })
      .click();
    await expect
      .poll(async () => (await pickSlugs(page))[other])
      .not.toBe(before[other]);
    const after = await pickSlugs(page);
    after.forEach((slug, index) => {
      if (index !== other) expect(slug).toBe(before[index]);
    });
    expect(new Set(after).size).toBe(5);
    await expect(page.getByTestId("suggest-said")).toContainText("Swapped");
    /* The row stays: focus is on its Swap, for the next one. */
    await expect(
      picks(page)
        .nth(other)
        .getByRole("button", { name: /^Swap / }),
    ).toBeFocused();

    /* People only rescale: the swapped set stays. */
    await page.getByRole("button", { name: "More people" }).click();
    expect(await pickSlugs(page)).toEqual(after);

    /* Shuffle draws a new set (a few tries: a draw may repeat). */
    let shuffled = after;
    for (let i = 0; i < 4 && shuffled.join() === after.join(); i++) {
      await page.getByRole("button", { name: "Shuffle" }).click();
      shuffled = await pickSlugs(page);
    }
    expect(shuffled.join()).not.toBe(after.join());
    await expect(picks(page).filter({ hasText: "fish twice" })).toHaveCount(2);
  });

  test("weeknight is a time, and a wish narrows the set", async ({ page }) => {
    await openSuggest(page);
    await page.getByTestId("suggest-weeknight").check();
    const minutes = await page
      .getByTestId("suggest-pick")
      .evaluateAll((rows) =>
        rows.map((row) => row.querySelector("span")?.textContent ?? ""),
      );
    expect(minutes.length).toBeGreaterThan(0);
    for (const text of minutes) {
      expect(Number.parseInt(text, 10)).toBeLessThanOrEqual(45);
    }

    /* "chicken" as a must: only the quick chicken dinner fits. */
    await page.getByLabel("New wish").fill("chicken");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByTestId("suggest-wish")).toContainText(
      "2 in the book",
    );
    await expect(picks(page)).toHaveCount(1);
    await expect(picks(page)).toHaveAttribute(
      "data-slug",
      "sheet-pan-chicken-fajitas",
    );
    await expect(picks(page).getByTestId("suggest-why")).toContainText(
      "chicken",
    );
    await expect(page.getByTestId("suggest-report")).toContainText(
      "Only 1 of 5 dinners fit these choices.",
    );

    /* "no X" leaves out: no Must toggle. A Remove keeps focus in the list. */
    await page.getByLabel("New wish").fill("no mushrooms");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const leaving = page.getByTestId("suggest-wish").filter({
      hasText: "no mushrooms",
    });
    await expect(leaving).toContainText("left out");
    await expect(leaving.getByRole("button", { name: /Must/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Remove chicken" }).click();
    await expect(
      page.getByRole("button", { name: "Remove no mushrooms" }),
    ).toBeFocused();
    await page.getByRole("button", { name: "Remove no mushrooms" }).click();
    await expect(page.getByLabel("New wish")).toBeFocused();
  });

  test("Add all to a list, at the people's scale", async ({ page }) => {
    await openSuggest(page);
    await page.getByRole("button", { name: "fish twice" }).click();
    await page.getByRole("button", { name: "Fewer dinners" }).click();
    await page.getByRole("button", { name: "Fewer dinners" }).click();
    await page.getByRole("button", { name: "Fewer dinners" }).click();
    await expect(picks(page)).toHaveCount(2);
    /* Salmon serves 2, scampi 4: for 2, salmon as written, scampi halved. */
    await expect(
      picks(page)
        .filter({ hasText: "Shrimp Scampi" })
        .getByTestId("suggest-why"),
    ).toContainText("serves 4 · make ½×");

    const add = page.getByTestId("suggest-add");
    await add.getByRole("button", { name: "Add to shopping list" }).click();
    await expect(add.getByTestId("shopping-add-result")).toContainText(
      "items added to the shopping list.",
    );

    await page.goto("/shopping");
    const list = page.getByTestId("shopping-list");
    await expect(list).toContainText("Lemon Garlic Salmon");
    await expect(list).toContainText("Shrimp Scampi");
    /* 1 lb shrimp at ½. */
    await expect(list.locator('[data-key="name:shrimp"]')).toContainText(
      "8 oz shrimp",
    );
  });

  test("offline: the set is kept over a reload, and Swap and Add still work", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await waitForWorker(page);
    await openSuggest(page);
    const kept = await pickSlugs(page);

    await context.setOffline(true);
    try {
      await page.reload();
      await expect(page.getByTestId("suggest-set")).toHaveAttribute(
        "data-ready",
        "true",
      );
      expect(await pickSlugs(page)).toEqual(kept);

      await expectHydrated(page.getByRole("button", { name: "Shuffle" }));
      await picks(page)
        .first()
        .getByRole("button", { name: /^Swap / })
        .click();
      await expect
        .poll(async () => (await pickSlugs(page))[0])
        .not.toBe(kept[0]);

      /* Two fish for 2: salmon as written, scampi halved. */
      await page.getByRole("button", { name: "fish twice" }).click();
      for (let i = 0; i < 3; i++) {
        await page.getByRole("button", { name: "Fewer dinners" }).click();
      }
      await expect(picks(page)).toHaveCount(2);
      const add = page.getByTestId("suggest-add");
      await add.getByRole("button", { name: "Add to shopping list" }).click();
      await expect(add.getByTestId("shopping-add-result")).toContainText(
        "items added to the shopping list.",
      );

      await page.goto("/shopping");
      const list = page.getByTestId("shopping-list");
      await expect(list).toContainText("Lemon Garlic Salmon");
      await expect(list).toContainText("Shrimp Scampi");
      await expect(list.locator('[data-key="name:shrimp"]')).toContainText(
        "8 oz shrimp",
      );
    } finally {
      await context.setOffline(false);
    }
  });

  for (const mode of ["light", "dark"] as const) {
    test(`no WCAG violations in ${mode}`, async ({ page }) => {
      await setMode(page, mode);
      await openSuggest(page);
      await expectMode(page, mode);
      await page.getByRole("button", { name: "fish twice" }).click();
      await page.getByLabel("New wish").fill("garlic");
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect(page.getByTestId("suggest-wish")).toHaveCount(1);
      await expectNoViolations(page);
    });
  }

  /* A phone's first screen: the header, the lede and the set's top. The
   * set is taller than the screen, and the sticky header and tab bar would
   * cover an element shot of it. */
  for (const mode of ["light", "dark"] as const) {
    test(`the page, on a phone, in ${mode} @visual`, async ({ page }) => {
      await setMode(page, mode);
      await page.setViewportSize({ width: 390, height: 844 });
      await openSuggest(page);
      await expectMode(page, mode);
      await page.getByRole("button", { name: "fish twice" }).click();
      await expect(picks(page).filter({ hasText: "fish twice" })).toHaveCount(
        2,
      );
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot(`suggest-phone-${mode}.png`);
    });
  }

  test("the page at 1280 @visual", async ({ page }) => {
    await setMode(page, "light");
    await page.setViewportSize({ width: 1280, height: 900 });
    await openSuggest(page);
    await page.getByRole("button", { name: "fish twice" }).click();
    await expect(picks(page).filter({ hasText: "fish twice" })).toHaveCount(2);
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator("main")).toHaveScreenshot("suggest-desktop.png");
  });
});
