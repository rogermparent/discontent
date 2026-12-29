import { existsSync } from "node:fs";
import path from "node:path";
import { expect, type Browser, type Page } from "@playwright/test";

/** The app that people sign in to (`signed-in.ts`). */
export const APP = "http://localhost:3017";

export const box = (page: Page, title: string) =>
  page.getByRole("checkbox", { name: title, exact: true });

export async function signIn(page: Page) {
  await page.getByLabel("Email").fill("ada@example.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery");
  await page.getByRole("button", { name: /sign in/i }).click();
}

/* Signing in is limited to a few tries a minute, so most tests do it once. */
const SIGNED_IN = path.resolve(
  __dirname,
  "../test-copies-phone/signed-in.json",
);
export const signedIn = async (browser: Browser) => {
  const kept = existsSync(SIGNED_IN);
  const context = await browser.newContext(
    kept ? { storageState: SIGNED_IN } : {},
  );
  const page = await context.newPage();
  await page.goto(APP);
  if (!kept) {
    await signIn(page);
    await expect(page.getByRole("link", { name: /^Farm/ })).toBeVisible();
    await context.storageState({ path: SIGNED_IN });
  }
  return { context, page };
};
