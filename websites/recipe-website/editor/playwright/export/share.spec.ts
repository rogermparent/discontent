import { test, expect } from "@playwright/test";

/**
 * What a chat app or a search engine reads from the public site: it runs no
 * script, so these ask for the files alone. `serve-export.mjs` builds with
 * `ROOT_URL=https://recipes.example.com`.
 */
const SITE = "https://recipes.example.com";

function tags(html: string): Record<string, string> {
  return Object.fromEntries(
    [
      ...html.matchAll(
        /<meta (?:property|name)="([^"]+)" content="([^"]*)"\/?>/g,
      ),
    ].map(([, name, content]) => [name, content]),
  );
}

test.describe("A shared link's preview", () => {
  test("a recipe shows its photo, name and description", async ({
    request,
  }) => {
    const html = await (await request.get("/recipe/salt-brine")).text();
    const card = tags(html);
    expect(card).toMatchObject({
      "og:title": "Salt Brine",
      "og:description": "A plain brine, with a photo.",
      "og:url": `${SITE}/recipe/salt-brine`,
      "og:site_name": "Recipe Book",
      "og:type": "article",
      "og:image:width": "1200",
      "og:image:height": "630",
      "twitter:card": "summary_large_image",
    });
    expect(html).toContain(
      `<link rel="canonical" href="${SITE}/recipe/salt-brine"/>`,
    );

    /* The picture is a file of this build, not only an address. */
    const image = card["og:image"];
    expect(image.startsWith(`${SITE}/image/uploads/recipe/salt-brine/`)).toBe(
      true,
    );
    const photo = await request.get(image.slice(SITE.length));
    expect(photo.ok()).toBe(true);
    expect(photo.headers()["content-type"]).toBe("image/jpeg");
  });

  test("a recipe's own page can be told from any other", async ({
    request,
  }) => {
    /* What the editor looks for before it offers a link (`useLinkState.ts`). */
    const mark = /"@type":\s*"Recipe"/;
    expect(await (await request.get("/recipe/salt-brine")).text()).toMatch(
      mark,
    );
    expect(await (await request.get("/")).text()).not.toMatch(mark);
    /* And which recipe it was built from, photo and all (`recipeMark.ts`). */
    const said = tags(await (await request.get("/recipe/salt-brine")).text());
    expect(said["recipe-version"]).toMatch(/^[0-9a-z]+$/);
    expect(Number(said["recipe-photo"])).toBeGreaterThan(0);
    const gone = await request.get("/recipe/not-a-recipe");
    expect(gone.status()).toBe(404);
  });

  test("a visitor sends the site's own address for the page", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.assign(navigator, {
        share: async (data: ShareData) => {
          document.title = data.url ?? "";
        },
      });
    });
    await page.goto("/recipe/salt-brine");
    const sheet = page.getByRole("dialog", {
      name: "Send or print this recipe",
    });
    await expect(async () => {
      await page
        .getByRole("button", { name: "Send or print this recipe" })
        .click();
      await expect(sheet).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(sheet).toContainText("Opens this page, with the photo");
    await sheet.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page).toHaveTitle(`${SITE}/recipe/salt-brine`);
  });

  test("a page with no photo shows the site's icon", async ({ request }) => {
    for (const path of ["/", "/drinks", "/recipe/onion-soup"]) {
      const card = tags(await (await request.get(path)).text());
      expect(card["og:image"], path).toBe(`${SITE}/icons/icon-512.png`);
      expect(card["twitter:card"], path).toBe("summary");
      expect(card["og:title"], path).toBeTruthy();
      expect(card["og:description"], path).toBeTruthy();
    }
  });

  test("the sitemap lists pages that exist, and robots.txt names it", async ({
    request,
  }) => {
    const xml = await (await request.get("/sitemap.xml")).text();
    const listed = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, l]) => l);
    expect(listed).toContain(`${SITE}/recipe/salt-brine`);
    expect(listed).toContain(`${SITE}/tags/soup`);
    expect(new Set(listed).size).toBe(listed.length);
    for (const url of listed) {
      expect(url.startsWith(`${SITE}/`), url).toBe(true);
      const page = await request.get(url.slice(SITE.length));
      expect(page.ok(), url).toBe(true);
    }
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  });
});
