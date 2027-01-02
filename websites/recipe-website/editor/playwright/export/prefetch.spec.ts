import { test, expect, type Page } from "@playwright/test";

/*
 * Links on the public site are quick because Next fetches ahead of a tap: a
 * few small files beside each page a link on screen goes to. Two of them are
 * the same for every recipe, and the build keeps one of each
 * (`export/scripts/share-prefetch.mjs`), which Cloudflare Pages answers for
 * every page's address by `_redirects`, as `serve-export.mjs` has `serve` do.
 * These hold Next's router to what that relies on. After an update of Next
 * they may fail while the site still works, only slower: read that script.
 */

/** What a page asks for, by path, with how it was answered. */
function watch(page: Page) {
  const answers = new Map<string, number>();
  page.on("response", (response) => {
    answers.set(
      decodeURIComponent(new URL(response.url()).pathname),
      response.status(),
    );
  });
  return answers;
}
const paths = (answers: Map<string, number>, end: string) =>
  [...answers.keys()].filter((path) => path.endsWith(end));

const RECIPES = [
  ["black-bean-tacos", "Black Bean Tacos"],
  ["red-lentil-dal", "Red Lentil Dal"],
] as const;

test("a recipe is here before its link is pressed", async ({ page }) => {
  const answers = watch(page);
  /* A list first: this browser has seen no recipe's page yet, so the router
     has the route's shape to learn, from the shared file. */
  await page.goto("/tags/beans");
  for (const [slug] of RECIPES) {
    await page.locator(`a[href="/recipe/${slug}"]`).first().hover();
    await expect
      .poll(() =>
        paths(answers, ".__PAGE__.txt").some((path) =>
          path.startsWith(`/recipe/${slug}/`),
        ),
      )
      .toBe(true);
  }
  expect(
    paths(answers, "/__next._tree.txt").some((path) =>
      path.startsWith("/recipe/"),
    ),
  ).toBe(true);
  /* Nothing it asked ahead for was missing. */
  expect(
    [...answers].filter(
      ([path, status]) => path.includes("/__next.") && status >= 400,
    ),
  ).toEqual([]);

  /* Each opens as itself, in this page, and asks for its data no second time. */
  await page.evaluate(() => {
    (window as unknown as { stayed: boolean }).stayed = true;
  });
  for (const [slug, name] of RECIPES) {
    await page.locator(`a[href="/recipe/${slug}"]`).first().click();
    await expect(page).toHaveURL(`/recipe/${slug}`);
    await expect(
      page.getByRole("heading", { level: 1, name, exact: true }),
    ).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL("/tags/beans");
  }
  expect(
    await page.evaluate(
      () => (window as unknown as { stayed?: boolean }).stayed,
    ),
  ).toBe(true);
  expect(
    RECIPES.map(([slug]) => `/recipe/${slug}.txt`).filter((path) =>
      answers.has(path),
    ),
  ).toEqual([]);
});

test("a tag's page is too, from a recipe", async ({ page }) => {
  const answers = watch(page);
  await page.goto("/recipe/red-lentil-dal");
  await page.locator('a[href="/tags/beans"]').first().hover();
  await expect
    .poll(() =>
      paths(answers, ".__PAGE__.txt").some((path) =>
        path.startsWith("/tags/beans/"),
      ),
    )
    .toBe(true);
  expect(
    [...answers].filter(
      ([path, status]) => path.includes("/__next.") && status >= 400,
    ),
  ).toEqual([]);
});

test("no page is left without the files it is fetched ahead by", async ({
  request,
}) => {
  for (const address of ["/recipe/onion-soup", "/tags/beans", "/recipes"]) {
    for (const file of ["__next._tree.txt", "__next._index.txt"]) {
      const answer = await request.get(`${address}/${file}`);
      expect(answer.status(), `${address}/${file}`).toBe(200);
      expect(answer.headers()["content-type"]).toContain("text/plain");
    }
  }
});
