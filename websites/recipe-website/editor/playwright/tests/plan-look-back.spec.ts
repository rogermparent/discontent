import { test, expect, type Page } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/*
 * 72b: "How did it go?" on a plan that is over, and the next plan started from
 * the answers. The plan was eaten yesterday, by the server's own clock, so the
 * year the next one is for is read off the page.
 */

const DAY = 24 * 60 * 60_000;
const yesterday = () => new Date(Date.now() - DAY).toISOString().slice(0, 10);
const FAR = { timeout: 20_000 };
const lookBack = (page: Page) => page.getByTestId("look-back");
const dish = (page: Page, name: string) =>
  page.getByTestId("look-back-dish").filter({ hasText: name });

/** Axe with the chrome released (41f's Tf2): the pinned tab bar covers
 * whatever straddles the fold, which axe's target-size counts. Put back
 * after, so what follows and the pictures are the page as it is used. */
async function expectAccessible(page: Page) {
  const before = await page.evaluate(() => {
    const { dataset } = document.documentElement;
    const was = dataset.stickyChrome;
    dataset.stickyChrome = "off";
    return was;
  });
  await expectNoViolations(page);
  await page.evaluate((was) => {
    const { dataset } = document.documentElement;
    if (was === undefined) delete dataset.stickyChrome;
    else dataset.stickyChrome = was;
  }, before);
}

test.describe("How did it go? (72b) @mobile", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.beforeEach(
    async ({
      page,
      request,
      resetData,
      createApiToken,
      initializeContentGit,
    }) => {
      await resetData("drinks-bar");
      const headers = { authorization: `Bearer ${await createApiToken()}` };
      for (const name of [
        "Prime Rib",
        "Mashed Potatoes",
        "Green Bean Casserole",
      ]) {
        const made = await request.post("/api/recipes", {
          headers,
          data: { name, tags: ["christmas"] },
        });
        expect(made.status()).toBe(201);
      }
      const plan = await request.post("/api/groups", {
        headers,
        data: {
          name: "Christmas",
          slug: "christmas-dinner",
          date: yesterday(),
          tags: ["christmas"],
          items: [
            { recipe: "prime-rib", label: "Mains" },
            { recipe: "mashed-potatoes" },
            { recipe: "green-bean-casserole" },
          ],
        },
      });
      expect(plan.status()).toBe(201);
      await initializeContentGit();
      await page.goto("/");
      await signIn(page);
    },
  );

  test("each dish answered, then next year's plan starts from it", async ({
    page,
    browser,
    baseURL,
    getContentGitLog,
  }, testInfo) => {
    /* The homepage asks, and opens the questions. */
    await page.goto("/");
    const ask = page.getByTestId("home-look-back");
    await expect(ask).toContainText("How did Christmas go?");
    await expectAccessible(page);
    await testInfo.attach("home-asks", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await expectHydrated(ask);
    await ask.click();
    await expect(page).toHaveURL(/\/group\/christmas-dinner\?look-back=1$/);

    const save = lookBack(page).getByRole("button", {
      name: "Save for next year",
    });
    await expectHydrated(save);
    await expect(save).toBeDisabled();
    await dish(page, "Prime Rib")
      .getByRole("button", { name: "Again" })
      .click();
    await page
      .getByLabel("Note for next time: Prime Rib")
      .fill("Took 40 minutes longer than planned");
    const potatoes = dish(page, "Mashed Potatoes");
    await potatoes.getByRole("button", { name: "Change" }).click();
    await potatoes.getByRole("button", { name: "Too much" }).click();
    await dish(page, "Green Bean Casserole")
      .getByRole("button", { name: "Skip" })
      .click();
    for (const mode of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: mode });
      await expectAccessible(page);
      await testInfo.attach(`questions-${mode}`, {
        body: await lookBack(page).screenshot(),
        contentType: "image/png",
      });
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await save.click();
    await expect(lookBack(page)).toContainText(
      "2 dishes, half the Mashed Potatoes, no Green Bean Casserole.",
      FAR,
    );
    expect((await getContentGitLog())[0]).toContain("How it went: Christmas");
    const next = lookBack(page).getByRole("link", {
      name: /^Start a \d{4} plan$/,
    });
    const year = /\d{4}/.exec((await next.textContent())!)![0];

    /* The dish's word for next time is on its own page too. */
    await page.goto("/recipe/prime-rib");
    await expect(page.getByTestId("next-time")).toHaveText(
      "Next time: Took 40 minutes longer than planned",
    );
    /* And a guest is told none of it, on either page. */
    const guest = await browser.newContext({ baseURL });
    const guestPage = await guest.newPage();
    for (const path of [
      "/group/christmas-dinner?look-back=1",
      "/recipe/prime-rib",
      "/",
    ]) {
      await guestPage.goto(path);
      await expect(guestPage.getByRole("heading").first()).toBeVisible();
      const html = await guestPage.content();
      expect(html).not.toContain("40 minutes longer");
      expect(html).not.toContain("half the Mashed");
    }
    await expect(lookBack(guestPage)).toHaveCount(0);
    await guest.close();

    /* The next November, the homepage starts from it. */
    await page.clock.setFixedTime(new Date(Number(year), 10, 20, 12));
    await page.goto("/");
    const card = page.getByTestId("feast-plan-look-back");
    await expect(card).toContainText(`Christmas ${year}`);
    await expect(card).toContainText(
      "2 dishes, half the Mashed Potatoes, no Green Bean Casserole.",
    );
    await expectAccessible(page);
    await testInfo.attach("home-starts-from-it", {
      body: await card.screenshot(),
      contentType: "image/png",
    });
    const start = card.getByTestId("feast-plan-again");
    await expectHydrated(start);
    await start.click();
    await expect(page).toHaveURL(
      new RegExp(`/group/new\\?from=christmas-dinner&year=${year}$`),
    );
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
      `Christmas ${year}`,
    );
    await expect(page.getByTestId("group-item-row")).toHaveCount(2);
    await expect(page.getByText("Selected: Prime Rib")).toBeVisible();
    await expect(page.getByText("Selected: Mashed Potatoes")).toBeVisible();
    await expect(page.locator('input[name="items[1].scale"]')).toHaveValue(
      "1/2",
    );
    await page.getByRole("button", { name: "Submit" }).click();
    await expect(page).toHaveURL(new RegExp(`/group/christmas-${year}$`), FAR);
    await expect(page.getByTestId("plan-next-time").first()).toContainText(
      "Took 40 minutes longer",
    );
  });

  test("Not now puts it off; the More menu still asks", async ({ page }) => {
    await page.goto("/group/christmas-dinner");
    const later = lookBack(page).getByRole("button", { name: "Not now" });
    await expectHydrated(later);
    await later.click();
    await expect(lookBack(page)).toHaveCount(0);
    await page.goto("/");
    await expect(page.getByTestId("home-look-back")).toHaveCount(0);

    await page.goto("/group/christmas-dinner");
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.click();
    await page.getByRole("link", { name: "How did it go?" }).click();
    await expect(
      lookBack(page).getByRole("button", { name: "Save for next year" }),
    ).toBeVisible();
  });
});
