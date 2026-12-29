import { test, expect } from "../support/test";
import { expectMode, expectNoViolations } from "../support/a11y";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * Picking a side of an "X or Y" line (docs/pick-a-side.md) in a real browser:
 * a thumb's width of button, the line, the address and the cook view.
 */

const SLUG = "garden-punch";

const PUNCH = {
  name: "Garden Punch",
  slug: SLUG,
  ingredients: [
    '<Multiplyable baseNumber="1" /> oz gin (or vodka)',
    '<Multiplyable baseNumber="1/2" /> oz honey or maple syrup',
  ],
  instructions: [{ text: "Shake the gin with the honey." }],
};

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test("a side picked on the page goes to the cook view", async ({
  page,
  resetData,
  initializeContentGit,
  request,
  createApiToken,
}) => {
  await resetData("shopping");
  await initializeContentGit();
  const made = await request.post("/api/recipes", {
    headers: { authorization: `Bearer ${await createApiToken()}` },
    data: PUNCH,
  });
  expect(made.status()).toBe(201);
  await page.goto("/");
  await signIn(page);

  await page.goto(`/recipe/${SLUG}`);
  const line = page
    .getByRole("list", { name: "Ingredients" })
    .getByRole("listitem")
    .first();
  const vodka = line.getByRole("button", { name: "vodka" });
  await expectHydrated(vodka);
  await vodka.tap();
  await expect(line).toContainText("oz vodka");
  await expect(vodka).toHaveAttribute("aria-pressed", "true");
  await expect(line.getByRole("checkbox")).not.toBeChecked();
  await expect(page).toHaveURL(/\?pick=vodka$/);

  for (const mode of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
    await expectMode(page, mode);
    await expectNoViolations(page, { include: ["[data-testid=line-sides]"] });
  }

  /* Another visit remembers it, and the cook view has it. */
  await page.goto(`/recipe/${SLUG}?cook=1`);
  const uses = page.getByTestId("cook-step-uses");
  await expect(uses.getByRole("button", { name: "vodka" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await uses.getByRole("button", { name: "gin" }).tap();
  await expect(uses.getByRole("listitem").first()).toContainText("oz gin");
  await expect(uses.getByTestId("line-pick-as-written").first()).toBeVisible();
});
