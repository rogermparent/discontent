/* What Playwright's own waits don't cover. */
import { expect } from "@playwright/test";

/** Until React answers for `locator`: a press before that is lost. */
export async function ready(locator) {
  await locator.waitFor();
  await expect
    .poll(() =>
      locator.evaluate((element) =>
        Object.keys(element).some((key) => key.startsWith("__reactProps$")),
      ),
    )
    .toBe(true);
}

/** Until the page's pictures in view have loaded. */
export async function pictures(page) {
  await page.waitForFunction(() =>
    [...document.images].every(
      (image) =>
        image.complete || image.getBoundingClientRect().top > innerHeight,
    ),
  );
}

export async function signIn(page, address, { email, password }) {
  await page.goto(`${address}/login`);
  const submit = page
    .getByRole("main")
    .getByRole("button", { name: "Sign in", exact: true });
  await ready(submit);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await submit.click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}
