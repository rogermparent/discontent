import type { Browser, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/*
 * Settings › People: a link that invites someone, and one that resets a
 * forgotten password, each opened by somebody else in a browser of their own.
 */
const OWNER = "admin@nextmail.com";
const GUEST = "guest@example.com";
const PASSWORD = "password";
const NEXT = "Better Password 2";

async function newLink(page: Page): Promise<string> {
  const field = page.getByTestId("new-link").getByLabel("Link to send");
  await expect(field).toHaveValue(/\/account-link#/);
  return field.inputValue();
}

async function makeInvite(page: Page): Promise<string> {
  await page.goto("/settings/people");
  const invite = page.getByRole("region", { name: "Invite someone" });
  const make = invite.getByRole("button", { name: "Make invite link" });
  await expectHydrated(make);
  await invite.getByLabel("Their email").fill(GUEST);
  await invite.getByLabel("Your password").fill(PASSWORD);
  await make.click();
  return newLink(page);
}

async function choose(page: Page, button: string, next = NEXT, repeat = next) {
  const [first, second] = await page
    .getByRole("main")
    .locator('input[type="password"]')
    .all();
  await first.fill(next);
  await second.fill(repeat);
  await page.getByRole("button", { name: button }).click();
}

async function elsewhere(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

test.describe("Account links", () => {
  test.beforeEach(async ({ page, resetData, initializeContentGit }) => {
    test.slow();
    await resetData("three-recipes");
    await initializeContentGit();
    await page.goto("/");
    await signIn(page);
  });

  test("an invite makes one account, and works once", async ({
    page,
    browser,
  }) => {
    await page.goto("/settings/people");
    await expectNoViolations(page);
    const invite = page.getByRole("region", { name: "Invite someone" });
    const make = invite.getByRole("button", { name: "Make invite link" });
    await expectHydrated(make);
    await invite.getByLabel("Their email").fill(GUEST);
    await invite.getByLabel("Your password").fill("not it");
    await make.click();
    await expect(invite.getByRole("alert")).toHaveText(
      "That isn't your password.",
    );
    await expect(invite.getByLabel("Their email")).toHaveValue(GUEST);
    await invite.getByLabel("Your password").fill(PASSWORD);
    await make.click();
    const url = await newLink(page);
    await expect(page.getByTestId("new-link")).toContainText(
      "only opens on this computer",
    );
    await expect(page.getByTestId("link-list")).toContainText(GUEST);
    await expectNoViolations(page);

    /* Shown once: the page opened again hasn't got it. */
    await page.reload();
    await expect(page.getByTestId("link-list")).toContainText(GUEST);
    await expect(page.getByTestId("new-link")).toHaveCount(0);
    expect(await page.content()).not.toContain(url.split("#")[1]);

    /* The one who made it is told whose it is. */
    await page.goto(url);
    await expect(
      page.getByRole("heading", { name: `This link is for ${GUEST}` }),
    ).toBeVisible();

    const phone = await elsewhere(browser);
    const asked: string[] = [];
    phone.on("request", (request) => {
      /* A request leaves the part after the `#` behind; its headers might not. */
      asked.push(
        request.url().split("#")[0],
        JSON.stringify(request.headers()),
      );
    });
    await phone.goto(url);
    await expect(
      phone.getByRole("heading", { name: "Make your account" }),
    ).toBeVisible();
    await expect(phone.getByRole("main")).toContainText(GUEST);
    await expectNoViolations(phone);
    await choose(phone, "Make account", NEXT, "Better Password 3");
    await expect(phone.locator("#link-error")).toHaveText(
      "The two passwords differ.",
    );
    await expect(phone.getByLabel("Password again")).toBeFocused();
    await choose(phone, "Make account");
    await expect(phone).toHaveURL(/\/$/);
    await phone.goto("/settings/account");
    await expect(phone.getByRole("main")).toContainText(
      `Signed in as ${GUEST}`,
    );
    /* The secret goes in the form's body alone: no address or header held it. */
    expect(asked.join("\n")).not.toContain(url.split("#")[1]);

    const again = await elsewhere(browser);
    await again.goto(url);
    await expect(
      again.getByRole("heading", { name: "This link doesn't work" }),
    ).toBeVisible();
    await expectNoViolations(again);

    await page.goto("/settings/people");
    await expect(page.getByTestId("account-list")).toContainText(GUEST);
    await expect(page.getByTestId("link-list")).toHaveCount(0);
    /* Committed, so a sync carries it. */
    await page.goto("/git");
    await expect(page.getByTestId("what-moved")).toContainText(
      "Add an account",
    );
  });

  test("a cancelled invite doesn't work", async ({ page, browser }) => {
    const url = await makeInvite(page);
    await page.getByRole("button", { name: "Done" }).click();
    await page
      .getByRole("button", { name: `Cancel the link for ${GUEST}` })
      .click();
    await expect(page.getByTestId("link-list")).toHaveCount(0);
    const phone = await elsewhere(browser);
    await phone.goto(url);
    await expect(
      phone.getByRole("heading", { name: "This link doesn't work" }),
    ).toBeVisible();
  });

  test("a reset link replaces the password and signs the old devices out", async ({
    page,
    browser,
  }) => {
    await page.goto("/settings/people");
    const ask = page.getByRole("button", {
      name: `Make a reset link for ${OWNER}`,
    });
    await expectHydrated(ask);
    await ask.click();
    const accounts = page.getByRole("region", { name: "Accounts" });
    await accounts.getByLabel("Your password").fill(PASSWORD);
    await accounts.getByRole("button", { name: "Make reset link" }).click();
    const url = await newLink(page);

    const phone = await elsewhere(browser);
    await phone.goto(url);
    await expect(
      phone.getByRole("heading", { name: "Choose a new password" }),
    ).toBeVisible();
    await expectNoViolations(phone);
    await choose(phone, "Save and sign in");
    await expect(phone).toHaveURL(/\/$/);
    await phone.goto("/settings/people");
    await expect(phone).toHaveURL(/\/settings\/people$/);

    /* The one it was made on is out, and the old password with it. */
    await page.goto("/settings/people");
    await expect(page).toHaveURL(/\/login\?redirectTo=/);
    await expect(page.getByText("Forgot your password?")).toBeVisible();
    await fillSignInForm(page, { password: PASSWORD });
    await expect(
      page.getByText("That email and password don't match."),
    ).toBeVisible();
    await fillSignInForm(page, { password: NEXT });
    await expect(page).toHaveURL(/\/settings\/people$/);
  });
});
