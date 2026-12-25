import { createServer, request as ask, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { test, expect, type Page } from "@playwright/test";
import { expectCached, waitForWorker } from "./support";

/**
 * The public site with no signal, or one bar of it: a page says it is a kept
 * copy and how old, every recipe can be kept, and the site offers to install.
 * The rules themselves are the unit tests' (`exportKeptCopies.test.ts`); this
 * is that a real browser and its worker carry them out.
 */
const note = (page: Page) => page.locator("[data-kept-note]");

/**
 * The served site behind a gate: `hold()`, and it takes every request and says
 * nothing, as one bar of signal does; `release()` answers them all.
 */
async function weakSignal(target: string) {
  let held: (() => void)[] | undefined;
  const server: Server = createServer((incoming, outgoing) => {
    const pass = () =>
      ask(
        new URL(incoming.url ?? "/", target),
        { headers: incoming.headers },
        (answer) => {
          outgoing.writeHead(answer.statusCode ?? 500, answer.headers);
          answer.pipe(outgoing);
        },
      )
        .on("error", () => outgoing.destroy())
        .end();
    if (held) held.push(pass);
    else pass();
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return {
    origin: `http://localhost:${(server.address() as AddressInfo).port}`,
    hold: () => void (held ??= []),
    release: () => {
      const waiting = held ?? [];
      held = undefined;
      waiting.forEach((pass) => pass());
    },
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

test.describe("The public site's kept copies", () => {
  test("no signal: a kept page says from when, and looks again when it is back", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await waitForWorker(page);
    await page.goto("/recipe/onion-soup");
    await expectCached(page, "pages-v1", "/recipe/onion-soup");
    /* The site's own page: no line. */
    await expect(note(page)).toBeHidden();

    await context.setOffline(true);
    try {
      await page.goto("/recipe/onion-soup");
      await expect(note(page)).toHaveText(
        /^Your kept copy, from .+ today\. The site can’t be reached right now\.$/,
      );
      /* The lists there are this browser's own, whatever the page's age. */
      await page.goto("/shopping");
      await expect(
        page.getByRole("heading", { name: /shopping/i }).first(),
      ).toBeVisible();
      await expect(note(page)).toBeHidden();
      await page.goto("/recipe/onion-soup");
      await expect(note(page)).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
    await expect(note(page)).toContainText("It’s still the newest.", {
      timeout: 40_000,
    });
  });

  test("one bar of signal: the kept copy shows, and the late page is checked", async ({
    page,
    baseURL,
  }) => {
    const site = await weakSignal(baseURL!);
    try {
      await page.goto(site.origin);
      await waitForWorker(page);
      await page.goto(`${site.origin}/recipe/onion-soup`);
      await expectCached(page, "pages-v1", "/recipe/onion-soup");

      site.hold();
      await page.goto(`${site.origin}/recipe/onion-soup`, {
        waitUntil: "commit",
      });
      await expect(
        page.getByRole("heading", { level: 1, name: "Onion Soup" }),
      ).toBeVisible();
      await expect(note(page)).toContainText("Newer one loading.");
      site.release();
      await expect(note(page)).toContainText("It’s still the newest.");
    } finally {
      site.release();
      site.close();
    }
  });

  test("a recipe opened by a link inside the site is kept too", async ({
    page,
  }) => {
    await page.goto("/recipes");
    await waitForWorker(page);
    await page
      .getByRole("link", { name: /Onion Soup/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/recipe\/onion-soup$/);
    await expectCached(page, "pages-v1", "/recipe/onion-soup");
  });

  test("every recipe kept from Saved: ones never opened work with no signal", async ({
    page,
    context,
  }) => {
    await page.goto("/bookmarks");
    await waitForWorker(page);
    const panel = page.getByTestId("kept-here");
    await panel.getByRole("button", { name: /^Keep all \d+ \(.+\)$/ }).click();
    await expect(panel).toContainText(/All \d+ recipes are on this device/);

    await context.setOffline(true);
    try {
      await page.goto("/recipe/spanish-omelette");
      await expect(
        page.getByRole("heading", { level: 1, name: "Spanish Omelette" }),
      ).toBeVisible();
      await expect(page.getByText("1 lb potatoes")).toBeVisible();
      await expect(page).toHaveTitle("Spanish Omelette");
      await expect(note(page)).toContainText(
        /^Your kept copy, from .+ today\./,
      );

      /* By a link, and a plan with its recipes. */
      await page.goto("/groups");
      await page.getByRole("link", { name: "Week of Oct 19" }).first().click();
      await expect(
        page.getByRole("heading", { level: 1, name: "Week of Oct 19" }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: /Buttermilk Pancakes/ }).first(),
      ).toBeVisible();
      await expect(page.getByTestId("plan-browser-shopping")).toBeVisible();
      await page.goto("/tags/eggs");
      await expect(
        page.getByRole("link", { name: /Spanish Omelette/ }).first(),
      ).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });

  test("offers to install when the browser does, until Not now", async ({
    page,
  }) => {
    const offer = () =>
      page.evaluate(() => {
        window.dispatchEvent(
          Object.assign(new Event("beforeinstallprompt"), {
            prompt: async () => undefined,
            userChoice: Promise.resolve({ outcome: "dismissed" }),
          }),
        );
      });
    const card = page.getByTestId("install-card");
    await page.goto("/recipe/onion-soup");
    await offer();
    await expect(card).toContainText(
      "Opens like an app, with or without signal",
    );
    await card.getByRole("button", { name: "Not now" }).click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: "Onion Soup" }),
    ).toBeVisible();
    await offer();
    await expect(card).toHaveCount(0);
  });
});
