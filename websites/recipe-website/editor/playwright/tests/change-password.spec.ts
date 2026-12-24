import { test, expect } from "../support/test";
import { fillSignInForm, signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/*
 * 71h: Change password, from Account & devices — the current one asked for,
 * the other device signed out, this one kept, and only the new one signing
 * in afterwards. The account is the fixture's, in this worker's test content.
 */
const EMAIL = "admin@nextmail.com";
const CURRENT = "password";
const NEXT = "Better Password 2";

test.describe("Change password", () => {
  test("asks for the current one, signs the other device out and keeps this one", async ({
    page,
    browser,
    resetData,
    initializeContentGit,
  }) => {
    test.slow();
    await resetData("three-recipes");
    await initializeContentGit();
    const other = await browser.newContext();
    const phone = await other.newPage();
    await phone.goto("/");
    await signIn(phone);

    await page.goto("/");
    await signIn(page);
    await page.goto("/settings/account");
    await page.getByRole("link", { name: "Change password" }).click();
    await expect(page).toHaveURL(/\/settings\/account\/password$/);
    await expect(
      page.getByRole("heading", { name: "Change password", level: 1 }),
    ).toBeVisible();
    await expect(page.getByTestId("password-effects")).toContainText(
      "The other device on this editor is signed out.",
    );

    const current = page.getByLabel("Current password", { exact: true });
    const next = page.getByLabel("New password", { exact: true });
    const repeat = page.getByLabel("New password again", { exact: true });
    const change = page.getByRole("button", { name: "Change password" });
    await expectHydrated(change);

    /* The wrong current one: said, focused, and nothing changed. */
    await current.fill("not it");
    await next.fill(NEXT);
    await repeat.fill(NEXT);
    await change.click();
    await expect(page.locator("#password-error")).toHaveText(
      "That isn't your current password.",
    );
    await expect(current).toBeFocused();
    await expect(current).toHaveAttribute("aria-invalid", "true");
    await expect(next).toHaveValue("");
    await expectNoViolations(page);

    /* Two that differ. */
    await current.fill(CURRENT);
    await next.fill(NEXT);
    await repeat.fill("Better Password 3");
    await change.click();
    await expect(page.locator("#password-error")).toHaveText(
      "The two new passwords differ.",
    );
    await expect(repeat).toBeFocused();

    await current.fill(CURRENT);
    await next.fill(NEXT);
    await repeat.fill(NEXT);
    await change.click();
    await expect(page).toHaveURL(/\/settings\/account\?password=changed$/);
    await expect(
      page.getByText("Password changed.", { exact: false }),
    ).toBeVisible();
    await expect(page.locator("[data-session]")).toHaveCount(1);
    await expectNoViolations(page);

    /* The other device is out, and the old password with it. */
    await phone.goto("/settings");
    await expect(phone).toHaveURL(/\/login\?redirectTo=%2Fsettings$/);
    await fillSignInForm(phone, { email: EMAIL, password: CURRENT });
    await expect(
      phone.getByText("That email and password don't match."),
    ).toBeVisible();
    await fillSignInForm(phone, { email: EMAIL, password: NEXT });
    await expect(phone).toHaveURL(/\/settings$/);

    /* Committed, so a sync carries it. */
    await page.goto("/git");
    await expect(page.getByTestId("what-moved")).toContainText(
      "Change password",
    );
    await other.close();
  });
});
