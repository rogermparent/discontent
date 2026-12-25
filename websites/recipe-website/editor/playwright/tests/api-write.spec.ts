import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { test, expect } from "../support/test";
import { fixturePath } from "../support/tasks";

const execFileAsync = promisify(execFile);

/**
 * The JSON write API (22d).
 *
 * Two claims, and the second is the one the phase exists for.
 *
 * **Every write is authenticated.** There is no middleware in this editor
 * (guests are allowed; 47e kept it so), so each handler calls `authenticateRequest` itself. A route that
 * forgot would be an unauthenticated write path with nothing above it to catch
 * the omission, so every method here is asserted both without a token and with
 * one.
 *
 * **A write through the API revalidates in-process.** This is the whole
 * difference from 22c's CLI: a write that lands over HTTP goes through the
 * process that owns the render cache, so it fires the same
 * `revalidateContentWrite` a browser form fires (D9). Every case therefore
 * asserts the *rendered page* after the request — with no `resetData` and no
 * "Settings → Maintenance → Reload" in between, which is exactly what a stale
 * cache would need.
 *
 * These are also the only tests the routes have. A route file that imports a
 * cached read (`recipe/[slug]/route.ts` → `recipeItems`) cannot be loaded under
 * vitest, so vitest covers the pure pieces and this covers the routes (T17).
 */
test.describe("JSON write API", () => {
  let token: string;

  test.beforeEach(async ({ resetData, createApiToken }) => {
    /*
     * `importable-uploads` has no recipes and does have the HTML pages the
     * editor serves at `/uploads/*` — so the corpus starts empty (every recipe
     * below is one this suite created) and the import case has a real URL to
     * fetch from this same server.
     */
    await resetData("importable-uploads");
    token = await createApiToken();
  });

  const auth = () => ({ authorization: `Bearer ${token}` });

  test("refuses every write without a token, and accepts it with one", async ({
    request,
  }) => {
    const anonymous = await request.post("/api/recipes", {
      data: { name: "Sneaky" },
    });
    expect(anonymous.status()).toBe(401);
    expect((await anonymous.json()).error.code).toBe("unauthenticated");

    const bad = await request.post("/api/recipes", {
      headers: { authorization: "Bearer rcp_deadbeef_nope" },
      data: { name: "Sneaky" },
    });
    expect(bad.status()).toBe(401);

    const created = await request.post("/api/recipes", {
      headers: auth(),
      data: { name: "Sneaky" },
    });
    expect(created.status()).toBe(201);
    expect((await created.json()).slug).toBe("sneaky");
  });

  test("a read-only token reads but cannot write, and a revoked one is 401 (27b)", async ({
    request,
    createApiToken,
    revokeApiToken,
  }) => {
    const reader = await createApiToken(
      "admin@nextmail.com",
      "dashboard",
      "read",
    );
    const asReader = { authorization: `Bearer ${reader}` };

    const inventory = await request.get("/api/inventory", {
      headers: asReader,
    });
    expect(inventory.status()).toBe(200);
    expect(
      (await request.get("/api/git/status", { headers: asReader })).status(),
    ).toBe(200);

    const write = await request.post("/api/recipes", {
      headers: asReader,
      data: { name: "Sneaky" },
    });
    expect(write.status()).toBe(403);
    expect((await write.json()).error.code).toBe("forbidden");
    expect(
      (
        await request.post("/api/reindex", { headers: asReader, data: {} })
      ).status(),
    ).toBe(403);

    /* The write token minted in beforeEach still writes. */
    const created = await request.post("/api/recipes", {
      headers: auth(),
      data: { name: "Allowed" },
    });
    expect(created.status()).toBe(201);

    expect(await revokeApiToken("admin@nextmail.com", "dashboard")).toBe(1);
    const revoked = await request.get("/api/inventory", { headers: asReader });
    expect(revoked.status()).toBe(401);
  });

  test("a created recipe renders immediately, with no cache reload", async ({
    request,
    page,
  }) => {
    const response = await request.post("/api/recipes", {
      headers: auth(),
      data: {
        name: "API Naan",
        description: "Written over HTTP.",
        tags: ["Bread"],
        ingredients: ["2 cups flour"],
        instructions: ["Knead."],
      },
    });
    expect(response.status()).toBe(201);
    const { slug, url } = await response.json();
    expect(slug).toBe("api-naan");
    expect(url).toBe("/recipe/api-naan");

    await page.goto("/recipe/api-naan");
    await expect(page.getByRole("heading", { name: "API Naan" })).toBeVisible();

    await page.goto("/recipes");
    await expect(
      page.getByTestId("recipe-list").getByText("API Naan"),
    ).toBeVisible();
  });

  test("a duplicate create is 409, and ?overwrite=1 replaces it", async ({
    request,
    page,
  }) => {
    await request.post("/api/recipes", {
      headers: auth(),
      data: { name: "API Naan", description: "First." },
    });

    const conflict = await request.post("/api/recipes", {
      headers: auth(),
      data: { name: "API Naan", description: "Second." },
    });
    expect(conflict.status()).toBe(409);
    const body = await conflict.json();
    expect(body.error.code).toBe("slug_conflict");
    expect(body.error.slug).toBe("api-naan");

    const overwritten = await request.post("/api/recipes?overwrite=1", {
      headers: auth(),
      data: { name: "API Naan", description: "Second." },
    });
    expect(overwritten.status()).toBe(201);

    await page.goto("/recipe/api-naan");
    await expect(page.getByText("Second.")).toBeVisible();
  });

  test("imports a recipe with its citation and renders it", async ({
    request,
    page,
    baseURL,
  }) => {
    const source = new URL("/uploads/naan.html", baseURL!).href;
    const response = await request.post("/api/import", {
      headers: auth(),
      data: { url: source, tags: ["bread"] },
    });
    expect(response.status()).toBe(201);
    const { slug } = await response.json();
    expect(slug).toBe("naan");

    /*
     * The kept GET on this route returns the *record*, which is what
     * `RecipeSelect` reads — so this also pins that the write did not change
     * its shape.
     */
    const record = await request.get(`/api/recipe/${slug}`);
    expect(record.status()).toBe(200);
    const recipe = await record.json();
    expect(recipe.name).toBe("Naan");
    expect(recipe.source.url).toBe(source);

    await page.goto(`/recipe/${slug}`);
    await expect(page.getByTestId("recipe-source")).toContainText(
      "King Arthur Baking",
    );
  });

  test("a PUT renames and retitles, visible on both surfaces at once", async ({
    request,
    page,
  }) => {
    await request.post("/api/recipes", {
      headers: auth(),
      data: { name: "API Naan" },
    });

    const response = await request.put("/api/recipe/api-naan", {
      headers: auth(),
      data: { name: "Renamed Naan" },
    });
    expect(response.status()).toBe(200);
    /* No `slug` in the patch, so the URL deliberately does not move. */
    expect((await response.json()).slug).toBe("api-naan");

    await page.goto("/recipe/api-naan");
    await expect(
      page.getByRole("heading", { name: "Renamed Naan" }),
    ).toBeVisible();

    await page.goto("/recipes");
    await expect(
      page.getByTestId("recipe-list").getByText("Renamed Naan"),
    ).toBeVisible();
  });

  test("creates a group, adds to it, and refuses an unknown recipe without force", async ({
    request,
    page,
  }) => {
    await request.post("/api/recipes", {
      headers: auth(),
      data: { name: "API Naan" },
    });

    const created = await request.post("/api/groups", {
      headers: auth(),
      data: {
        name: "API week",
        kind: "meal-plan",
        slug: "api-week",
        items: ["api-naan:Mon · Dinner"],
      },
    });
    expect(created.status()).toBe(201);

    await page.goto("/group/api-week");
    await expect(page.getByTestId("group-kind")).toHaveText("Meal plan");
    const items = page.getByTestId("group-item");
    await expect(items).toHaveCount(1);
    await expect(page.getByTestId("group-item-label").first()).toHaveText(
      "Mon · Dinner",
    );
    await expect(items.nth(0)).toContainText("API Naan");

    await page.goto("/groups");
    await expect(
      page.getByTestId("group-list").getByText("API week"),
    ).toBeVisible();

    /* An item naming nothing is 422 by default — a legitimate state, refused. */
    const refused = await request.post("/api/group/api-week/items", {
      headers: auth(),
      data: { recipe: "ghost", label: "Tue · Dinner" },
    });
    expect(refused.status()).toBe(422);
    const refusedBody = await refused.json();
    expect(refusedBody.error.code).toBe("unknown_recipe");
    expect(refusedBody.error.recipes).toEqual(["ghost"]);

    const forced = await request.post("/api/group/api-week/items?force=1", {
      headers: auth(),
      data: { recipe: "ghost", label: "Tue · Dinner" },
    });
    expect(forced.status()).toBe(200);
    expect((await forced.json()).warnings).toEqual(["Unknown recipe: ghost"]);

    await page.goto("/group/api-week");
    await expect(page.getByTestId("group-item-missing")).toHaveText(
      "Recipe not found: ghost",
    );

    /* And the inverse takes it back out. */
    const removed = await request.delete("/api/group/api-week/items/ghost", {
      headers: auth(),
    });
    expect(removed.status()).toBe(200);
    await page.goto("/group/api-week");
    await expect(page.getByTestId("group-item-missing")).toHaveCount(0);
  });

  /**
   * Nested groups over the API (23c/D15–D17).
   *
   * On `nested-groups` rather than this suite's usual empty corpus, because
   * every assertion here is about a *shape* that already exists: `spring-menus`
   * holds `week-of-may-4`, so the cycle the API has to refuse is one hop away
   * and needs no setup writes to reach.
   */
  test("refuses a cycle, dangles a forced sub-group, and removes one by kind", async ({
    request,
    page,
    resetData,
    createApiToken,
  }) => {
    await resetData("nested-groups");
    const nestedToken = await createApiToken();
    const nestedAuth = () => ({ authorization: `Bearer ${nestedToken}` });

    /* The child cannot swallow its parent: `spring-menus` already holds it. */
    const cycle = await request.post("/api/group/week-of-may-4/items", {
      headers: nestedAuth(),
      data: { group: "spring-menus" },
    });
    expect(cycle.status()).toBe(422);
    const cycleBody = await cycle.json();
    expect(cycleBody.error.code).toBe("group_cycle");
    expect(cycleBody.error.groups).toEqual([
      "week-of-may-4",
      "spring-menus",
      "week-of-may-4",
    ]);

    /* Nor itself — and that one is caught before the existence check (T30). */
    const self = await request.post("/api/group/week-of-may-4/items", {
      headers: nestedAuth(),
      data: { group: "week-of-may-4" },
    });
    expect(self.status()).toBe(422);
    expect((await self.json()).error.groups).toEqual([
      "week-of-may-4",
      "week-of-may-4",
    ]);

    /* A sub-group that does not exist is the forceable case, like a recipe. */
    const ghost = await request.post("/api/group/week-of-may-4/items", {
      headers: nestedAuth(),
      data: { group: "ghost" },
    });
    expect(ghost.status()).toBe(422);
    const ghostBody = await ghost.json();
    expect(ghostBody.error.code).toBe("unknown_group");
    expect(ghostBody.error.groups).toEqual(["ghost"]);

    const forced = await request.post(
      "/api/group/week-of-may-4/items?force=1",
      { headers: nestedAuth(), data: { group: "ghost" } },
    );
    expect(forced.status()).toBe(200);
    expect((await forced.json()).warnings).toEqual(["Unknown group: ghost"]);

    await page.goto("/group/week-of-may-4");
    /*
     * `.last()`: the fixture's plan already dangles a *recipe* (`missing-recipe`,
     * Wed · Dinner), so the page holds two missing boxes — and the appended one
     * is the sub-group, which is also the assertion that `addItem` appends.
     */
    await expect(page.getByTestId("group-item-missing").last()).toHaveText(
      "Group not found: ghost",
    );

    /*
     * And the delete needs `?kind=group` to name the sub-group namespace: the
     * bare path means a recipe, which this group has no row for.
     */
    const wrongKind = await request.delete(
      "/api/group/spring-menus/items/week-of-may-4",
      { headers: nestedAuth() },
    );
    expect(wrongKind.status()).toBe(404);

    const removed = await request.delete(
      "/api/group/spring-menus/items/week-of-may-4?kind=group",
      { headers: nestedAuth() },
    );
    expect(removed.status()).toBe(200);

    await page.goto("/group/spring-menus");
    await expect(page.getByTestId("group-item-group")).toHaveCount(0);
    await expect(page.getByTestId("group-item")).toHaveCount(1);
  });

  /**
   * The featured seat (23a/D5) end to end.
   *
   * The homepage assertion is the point: featuring was form-only, so this is
   * the first time a non-browser caller can put something on the front page —
   * and because the write went through the editor's own process, the strip is
   * right on the very next navigation with no reload in between.
   */
  test("features a group via the API and the homepage shows it", async ({
    request,
    page,
  }) => {
    await request.post("/api/recipes", {
      headers: auth(),
      data: { name: "API Naan" },
    });
    await request.post("/api/groups", {
      headers: auth(),
      data: {
        name: "API week",
        kind: "meal-plan",
        slug: "api-week",
        items: ["api-naan:Mon · Dinner"],
      },
    });

    const anonymous = await request.post("/api/featured", {
      data: { group: "api-week", slug: "api-feature" },
    });
    expect(anonymous.status()).toBe(401);

    const featured = await request.post("/api/featured", {
      headers: auth(),
      data: { group: "api-week", slug: "api-feature" },
    });
    expect(featured.status()).toBe(201);
    expect(await featured.json()).toMatchObject({
      slug: "api-feature",
      group: "api-week",
      url: "/featured-recipe/api-feature",
    });

    /* The borrowed name, straight off the index — no group read at all. */
    const listed = await request.get("/api/featured");
    expect(listed.status()).toBe(200);
    const list = await listed.json();
    expect(list.total).toBe(1);
    expect(list.featured[0]).toMatchObject({
      slug: "api-feature",
      group: "api-week",
      name: "API week",
    });

    const featuredSection = page.getByRole("region", {
      name: "Featured",
      exact: true,
    });
    await page.goto("/featured-recipes");
    await expect(page.getByText("API week").first()).toBeVisible();
    /* 47h: on the homepage it is the newest plan, so the plan panel shows
     * it and Featured does not show it a second time. */
    await page.goto("/");
    await expect(
      page.getByRole("region", { name: "On the plan" }).getByText("API week"),
    ).toBeVisible();
    await expect(featuredSection.getByText("API week")).toHaveCount(0);

    /* And the inverse takes it back off the front page. */
    const removed = await request.delete("/api/featured/api-feature", {
      headers: auth(),
    });
    expect(removed.status()).toBe(200);
    expect(await removed.json()).toEqual({
      slug: "api-feature",
      deleted: true,
    });

    await page.goto("/featured-recipes");
    await expect(page.getByText("API week")).toHaveCount(0);
    await page.goto("/");
    /*
     * The whole section goes, since it was the only feature. Scoped rather than
     * a bare `getByText("API week")`: the homepage also lists every group, and
     * unfeaturing is not deleting.
     */
    await expect(
      page.getByRole("heading", { name: "Featured", exact: true }),
    ).toHaveCount(0);
    /* Which is the other half of the same claim. */
    await page.goto("/group/api-week");
    await expect(page.getByRole("heading", { name: "API week" })).toBeVisible();
  });

  /**
   * The group update seat (23a/D4).
   *
   * `PUT` on this same route is `setItems`; `PATCH` is everything *but* the
   * items, which is why the case checks the plan is still intact after both a
   * retitle and a rename.
   */
  test("a PATCH renames and re-describes a group", async ({
    request,
    page,
  }) => {
    await request.post("/api/recipes", {
      headers: auth(),
      data: { name: "API Naan" },
    });
    await request.post("/api/groups", {
      headers: auth(),
      data: {
        name: "API week",
        kind: "meal-plan",
        slug: "api-week",
        items: ["api-naan:Mon · Dinner"],
      },
    });

    const anonymous = await request.patch("/api/group/api-week", {
      data: { name: "Sneaky" },
    });
    expect(anonymous.status()).toBe(401);
    expect((await anonymous.json()).error.code).toBe("unauthenticated");

    const patched = await request.patch("/api/group/api-week", {
      headers: auth(),
      data: { name: "API fortnight", description: "Two weeks" },
    });
    expect(patched.status()).toBe(200);
    /* No `slug` in the patch, so the URL deliberately does not move. */
    expect((await patched.json()).slug).toBe("api-week");

    await page.goto("/group/api-week");
    await expect(
      page.getByRole("heading", { name: "API fortnight" }),
    ).toBeVisible();
    await expect(page.getByText("Two weeks")).toBeVisible();
    /* The items a patch may not touch are still there. */
    await expect(page.getByTestId("group-item")).toHaveCount(1);

    const renamed = await request.patch("/api/group/api-week", {
      headers: auth(),
      data: { slug: "api-fortnight" },
    });
    expect(renamed.status()).toBe(200);
    expect(await renamed.json()).toMatchObject({
      slug: "api-fortnight",
      url: "/group/api-fortnight",
    });

    await page.goto("/group/api-fortnight");
    await expect(
      page.getByRole("heading", { name: "API fortnight" }),
    ).toBeVisible();
    await expect(page.getByTestId("group-item")).toHaveCount(1);
    /* The old URL redirects permanently (the group's `formerSlugs`). */
    const old = await request.get("/group/api-week", { maxRedirects: 0 });
    expect(old.status()).toBe(308);
    expect(old.headers()["location"]).toMatch(/\/group\/api-fortnight$/);
  });

  test("a delete 404s the recipe page and leaves the group's row dangling", async ({
    request,
    page,
  }) => {
    await request.post("/api/recipes", {
      headers: auth(),
      data: { name: "API Naan" },
    });
    await request.post("/api/groups", {
      headers: auth(),
      data: {
        name: "API week",
        kind: "meal-plan",
        slug: "api-week",
        items: ["api-naan"],
      },
    });

    const response = await request.delete("/api/recipe/api-naan", {
      headers: auth(),
    });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({
      slug: "api-naan",
      deleted: true,
    });

    expect((await request.get("/recipe/api-naan")).status()).toBe(404);

    /*
     * Groups declare no references (D3), so the item survives as a dangling
     * slug — the same state `groups.spec.ts` covers from a fixture, reached
     * here by an actual delete.
     */
    await page.goto("/group/api-week");
    await expect(page.getByTestId("group-item-missing")).toHaveText(
      "Recipe not found: api-naan",
    );

    /* And the second delete is a 404, not a silent success. */
    const gone = await request.delete("/api/recipe/api-naan", {
      headers: auth(),
    });
    expect(gone.status()).toBe(404);
    expect((await gone.json()).error.code).toBe("not_found");
  });

  test("reads are public and search the server's own corpus", async ({
    request,
  }) => {
    await request.post("/api/recipes", {
      headers: auth(),
      data: { name: "API Naan", tags: ["bread"] },
    });

    const list = await request.get("/api/recipes");
    expect(list.status()).toBe(200);
    expect((await list.json()).recipes[0].slug).toBe("api-naan");

    const search = await request.get("/api/recipes?q=naan");
    expect(search.status()).toBe(200);
    const found = await search.json();
    expect(found.total).toBe(1);
    expect(found.recipes[0].slug).toBe("api-naan");

    const tagged = await request.get("/api/recipes?tag=bread");
    expect((await tagged.json()).total).toBe(1);

    /* The tag vocabulary is a public read too, and it is folded on write (D12). */
    const tags = await request.get("/api/tags");
    expect(tags.status()).toBe(200);
    expect(await tags.json()).toEqual({ tags: ["bread"] });

    const groups = await request.get("/api/groups");
    expect(groups.status()).toBe(200);
    expect((await groups.json()).total).toBe(0);
  });

  /**
   * The term seats over HTTP (31c): `/api/taxonomies/tag/…`. Writes need a
   * token, reads are public like `/api/tags`, a taxonomy the site does not
   * have is a 404, and a term written here renders on its page at once — the
   * `tag-terms` success config revalidating in-process.
   */
  test("writes terms: create, assign, rename and a guarded delete (31c)", async ({
    request,
    page,
  }) => {
    await request.post("/api/recipes", {
      headers: auth(),
      data: { name: "API Naan", tags: ["bread"] },
    });

    const anonymous = await request.post("/api/taxonomies/tag", {
      data: { label: "Flatbread" },
    });
    expect(anonymous.status()).toBe(401);
    expect((await request.get("/api/taxonomies/genre")).status()).toBe(404);

    const created = await request.post("/api/taxonomies/tag", {
      headers: auth(),
      data: { label: "Flatbread", description: "Pressed thin, baked hot." },
    });
    expect(created.status()).toBe(201);
    expect(await created.json()).toMatchObject({
      slug: "flatbread",
      url: "/tags/flatbread",
      tag: "flatbread",
    });

    /* 35-D10: an add naming no recipe is refused whole, before any write… */
    const refused = await request.post("/api/taxonomies/tag/flatbread/assign", {
      headers: auth(),
      data: { add: ["api-naan", "ghost"] },
    });
    expect(refused.status()).toBe(422);
    expect((await refused.json()).error).toMatchObject({
      code: "unknown_recipe",
      recipes: ["ghost"],
    });
    /* …unless forced: then it is `missing`, with a warning. */
    const assigned = await request.post(
      "/api/taxonomies/tag/flatbread/assign",
      {
        headers: auth(),
        data: { add: ["api-naan", "ghost"], force: true },
      },
    );
    expect(assigned.status()).toBe(200);
    expect(await assigned.json()).toMatchObject({
      updated: ["api-naan"],
      missing: ["ghost"],
      warnings: [expect.stringContaining('No recipe "ghost"')],
    });

    const got = await request.get("/api/taxonomies/tag/flatbread");
    expect(got.status()).toBe(200);
    expect(await got.json()).toMatchObject({
      label: "Flatbread",
      counts: { own: 1, withDescendants: 1 },
      recipes: ["api-naan"],
    });

    await page.goto("/tags/flatbread");
    await expect(
      page.getByRole("heading", { name: "Flatbread", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Pressed thin, baked hot.")).toBeVisible();

    const renamed = await request.post("/api/taxonomies/tag/flatbread/rename", {
      headers: auth(),
      data: { to: "Pressed Bread" },
    });
    expect(renamed.status()).toBe(200);
    expect(await renamed.json()).toMatchObject({
      from: "flatbread",
      slug: "pressed-bread",
      label: "Pressed Bread",
      recipes: ["api-naan"],
      aliases: ["flatbread"],
    });
    /* The seat answers by slug only; the old one is no term of its own. */
    expect((await request.get("/api/taxonomies/tag/flatbread")).status()).toBe(
      404,
    );
    await page.goto("/tags/pressed-bread");
    await expect(
      page.getByRole("heading", { name: "Pressed Bread", exact: true }),
    ).toBeVisible();
    /*
     * 34-D4: the old slug stays as an alias, so an old link lands on the
     * renamed term's page and `tag:<old>` still finds its recipes.
     */
    await page.goto("/tags/flatbread");
    await page.waitForURL((url) => url.pathname === "/tags/pressed-bread");
    await expect(
      page.getByRole("heading", { name: "Pressed Bread", exact: true }),
    ).toBeVisible();
    await page.goto("/search?q=tag%3Aflatbread");
    /* Slug refs: "bread" has a record too, so the results are banded. */
    await expect(
      page.getByRole("heading", { name: "API Naan", level: 3 }),
    ).toBeVisible({ timeout: 20_000 });

    /* Carried, so a bare delete is a conflict; `?unassign=1` gets past it. */
    const inUse = await request.delete("/api/taxonomies/tag/pressed-bread", {
      headers: auth(),
    });
    expect(inUse.status()).toBe(409);
    expect((await inUse.json()).error).toMatchObject({
      code: "term_in_use",
      recipes: ["api-naan"],
    });
    const deleted = await request.delete(
      "/api/taxonomies/tag/pressed-bread?unassign=1",
      { headers: auth() },
    );
    expect(deleted.status()).toBe(200);
    expect(await deleted.json()).toMatchObject({
      slug: "pressed-bread",
      deleted: true,
      recipes: ["api-naan"],
    });

    /* Slug refs: what is left is the record API Naan's "bread" made. */
    const listed = await request.get("/api/taxonomies/tag?records=1");
    expect(listed.status()).toBe(200);
    const left = await listed.json();
    expect(left.total).toBe(1);
    expect(JSON.stringify(left)).toContain('"bread"');
  });

  test("revalidate and reindex are gated, and answer 200 with a token", async ({
    request,
  }) => {
    expect((await request.post("/api/revalidate")).status()).toBe(401);

    const revalidated = await request.post("/api/revalidate", {
      headers: auth(),
    });
    expect(revalidated.status()).toBe(200);
    expect(await revalidated.json()).toEqual({ revalidated: true });

    expect((await request.post("/api/reindex")).status()).toBe(401);

    const reindexed = await request.post("/api/reindex", { headers: auth() });
    expect(reindexed.status()).toBe(200);
    expect((await reindexed.json()).rebuilt).toEqual([
      "recipes",
      "featured-recipes",
      "pages",
      "groups",
      /* The `tag` vocabulary's records, appended to the registry at 24c. */
      "tag-terms",
    ]);
    /* A `reindex` job since 39b (epic 39 D2): its id, and its per-type steps. */
    const { job } = await reindexed.json();
    expect(job).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    const view = await (
      await request.get(`/api/jobs/${job}`, { headers: auth() })
    ).json();
    expect(view.meta).toMatchObject({ kind: "reindex", status: "done" });
    expect(
      view.lines
        .filter((line: { phase: string }) => line.phase === "end")
        .map((line: { step: string }) => line.step)
        .filter((step: string) => step.startsWith("reindex.")),
    ).toEqual([
      "reindex.recipes",
      "reindex.featured-recipes",
      "reindex.pages",
      "reindex.groups",
      "reindex.tag-terms",
    ]);

    /* The body is optional, not unchecked: a malformed one is still a 400. */
    const malformed = await request.post("/api/reindex", {
      headers: { ...auth(), "content-type": "application/json" },
      data: "{not json",
    });
    expect(malformed.status()).toBe(400);
    expect((await malformed.json()).error.code).toBe("validation");

    const one = await request.post("/api/reindex", {
      headers: auth(),
      data: { contentType: "groups" },
    });
    expect(one.status()).toBe(200);
    expect((await one.json()).rebuilt).toEqual(["groups"]);
  });

  test("a malformed body is 400 with the CLI's error shape", async ({
    request,
  }) => {
    const empty = await request.post("/api/recipes", { headers: auth() });
    expect(empty.status()).toBe(400);
    expect((await empty.json()).error.code).toBe("validation");

    const wrong = await request.post("/api/recipes", {
      headers: auth(),
      data: { nmae: "typo" },
    });
    expect(wrong.status()).toBe(400);
    const body = await wrong.json();
    expect(body.error.code).toBe("validation");
    expect(Array.isArray(body.error.issues)).toBe(true);
  });

  test("inspects a page without writing, and only with a token (26b)", async ({
    request,
    baseURL,
  }) => {
    const url = new URL("/uploads/blackstone-nachos.html", baseURL!).href;
    const anonymous = await request.post("/api/inspect", { data: { url } });
    expect(anonymous.status()).toBe(401);

    const response = await request.post("/api/inspect", {
      headers: auth(),
      data: { url },
    });
    expect(response.status()).toBe(200);
    const result = await response.json();
    expect(result.partial).toBe(false);
    expect(result.draft.name).toBe("Blackstone Griddle Grilled Nachos");
    /* Plain lines: no multiplier markup in a draft. */
    expect(JSON.stringify(result.draft.ingredients)).not.toContain(
      "Multiplyable",
    );
    expect(result.images[0].url).toContain("recipe-imported-image-566x566.png");
    expect(result.jsonLd["@type"]).toBe("Recipe");

    /* Read-only: the corpus is still empty. */
    const list = await request.get("/api/recipes");
    expect((await list.json()).total).toBe(0);
  });

  test("lists a roundup and imports a pick with a term, each with its scope (34f)", async ({
    request,
    baseURL,
    createApiToken,
  }) => {
    const url = new URL("/uploads/roundup.html", baseURL!).href;
    for (const route of ["/api/inspect-list", "/api/import-list"]) {
      const anonymous = await request.post(route, {
        data: { url, pick: [1] },
      });
      expect(anonymous.status(), route).toBe(401);
    }

    /* A read token lists (it fetches, so it is authenticated) but not imports. */
    const reader = await createApiToken(
      "admin@nextmail.com",
      "dashboard",
      "read",
    );
    const asReader = { authorization: `Bearer ${reader}` };
    const listed = await request.post("/api/inspect-list", {
      headers: asReader,
      data: { url },
    });
    expect(listed.status()).toBe(200);
    const list = await listed.json();
    expect(list).toMatchObject({
      title: "Three Test Dinners",
      source: "links",
    });
    expect(list.items.map((item: { name: string }) => item.name)).toEqual([
      "Naan",
      "Katsudon",
      "Nachos",
    ]);
    const refused = await request.post("/api/import-list", {
      headers: asReader,
      data: { url, pick: [1] },
    });
    expect(refused.status()).toBe(403);

    const dry = await request.post("/api/import-list", {
      headers: auth(),
      data: { url, pick: [1], term: "api-roundup", dryRun: true },
    });
    expect(dry.status()).toBe(200);
    const dryRun = await dry.json();
    expect(dryRun.results[0].status).toBe("would-import");
    expect(dryRun.term).toMatchObject({ slug: "api-roundup", created: true });
    expect((await (await request.get("/api/recipes")).json()).total).toBe(0);

    const tooMany = await request.post("/api/import-list", {
      headers: auth(),
      data: { url, all: true, limit: 7 },
    });
    expect(tooMany.status()).toBe(400);

    const real = await request.post("/api/import-list", {
      headers: auth(),
      data: { url, pick: [1], term: "api-roundup" },
    });
    expect(real.status()).toBe(200);
    const imported = await real.json();
    expect(imported.results[0].status).toBe("imported");
    const slug = imported.results[0].slug;
    expect(imported.term).toMatchObject({
      slug: "api-roundup",
      created: true,
      updated: [slug],
    });

    const again = await request.post("/api/inspect-list", {
      headers: auth(),
      data: { url },
    });
    expect((await again.json()).items[0].existing).toBe(slug);
  });

  test("sets a recipe's image by URL and by upload, clears it, and dry-runs a create (26b)", async ({
    request,
    baseURL,
  }) => {
    await request.post("/api/recipes", {
      headers: auth(),
      data: { name: "Image Test" },
    });
    const seat = "/api/recipe/image-test/image";

    const anonymous = await request.put(seat, { data: { clear: true } });
    expect(anonymous.status()).toBe(401);

    const byUrl = await request.put(seat, {
      headers: auth(),
      data: {
        url: new URL("/uploads/recipe-imported-image-566x566.png", baseURL!)
          .href,
      },
    });
    expect(byUrl.status()).toBe(200);
    expect(await byUrl.json()).toMatchObject({
      slug: "image-test",
      image: "recipe-imported-image-566x566.png",
    });

    const byUpload = await request.put(seat, {
      headers: auth(),
      multipart: {
        file: {
          name: "upload.png",
          mimeType: "image/png",
          buffer: readFileSync(
            fixturePath("images", "recipe-6-test-image.png"),
          ),
        },
      },
    });
    expect(byUpload.status()).toBe(200);
    expect(await byUpload.json()).toMatchObject({
      image: "upload.png",
      previous: "recipe-imported-image-566x566.png",
    });
    /* The record the editor serves already says so: revalidated in-process. */
    const record = await request.get("/api/recipe/image-test");
    expect((await record.json()).image).toBe("upload.png");

    const notAnImage = await request.put(seat, {
      headers: auth(),
      multipart: {
        file: {
          name: "notes.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("hi"),
        },
      },
    });
    expect(notAnImage.status()).toBe(400);

    const cleared = await request.put(seat, {
      headers: auth(),
      data: { clear: true },
    });
    expect(await cleared.json()).toMatchObject({ image: null });

    const dry = await request.post("/api/recipes?dryRun=1", {
      headers: auth(),
      data: { name: "Image Test" },
    });
    expect(dry.status()).toBe(200);
    expect(await dry.json()).toMatchObject({
      dryRun: true,
      slug: "image-test",
      conflict: true,
    });
  });

  test("sets a term's picture by URL and by upload, and clears it (32c)", async ({
    request,
    baseURL,
    page,
    createApiToken,
  }) => {
    const seat = "/api/taxonomies/tag/flatbread/image";

    /* No record yet: a term needs one to hold a picture. */
    const missing = await request.put(seat, {
      headers: auth(),
      data: { clear: true },
    });
    expect(missing.status()).toBe(404);
    expect((await missing.json()).error.code).toBe("not_found");

    await request.post("/api/taxonomies/tag", {
      headers: auth(),
      data: { label: "Flatbread" },
    });

    /* The same guard as every term write: no token, a read token, a bad taxonomy. */
    expect((await request.put(seat, { data: { clear: true } })).status()).toBe(
      401,
    );
    const reader = await createApiToken(
      "admin@nextmail.com",
      "dashboard",
      "read",
    );
    expect(
      (
        await request.put(seat, {
          headers: { authorization: `Bearer ${reader}` },
          data: { clear: true },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await request.put("/api/taxonomies/genre/flatbread/image", {
          headers: auth(),
          data: { clear: true },
        })
      ).status(),
    ).toBe(404);

    const byUrl = await request.put(seat, {
      headers: auth(),
      data: {
        url: new URL("/uploads/recipe-imported-image-566x566.png", baseURL!)
          .href,
      },
    });
    expect(byUrl.status()).toBe(200);
    expect(await byUrl.json()).toMatchObject({
      slug: "flatbread",
      image: "recipe-imported-image-566x566.png",
      url: "/tags/flatbread",
    });

    const byUpload = await request.put(seat, {
      headers: auth(),
      multipart: {
        file: {
          name: "upload.png",
          mimeType: "image/png",
          buffer: readFileSync(
            fixturePath("images", "recipe-6-test-image.png"),
          ),
        },
      },
    });
    expect(byUpload.status()).toBe(200);
    expect(await byUpload.json()).toMatchObject({
      image: "upload.png",
      previous: "recipe-imported-image-566x566.png",
    });
    const record = await request.get("/api/taxonomies/tag/flatbread");
    expect((await record.json()).record.image).toBe("upload.png");
    /* Revalidated in-process: the term page draws it with no reload. */
    await page.goto("/tags/flatbread");
    await expect(
      page.getByTestId("term-image").getByRole("img", {
        name: "Photo of Flatbread",
      }),
    ).toBeVisible();

    const notAnImage = await request.put(seat, {
      headers: auth(),
      multipart: {
        file: {
          name: "notes.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("hi"),
        },
      },
    });
    expect(notAnImage.status()).toBe(400);

    const cleared = await request.put(seat, {
      headers: auth(),
      data: { clear: true },
    });
    expect(await cleared.json()).toMatchObject({
      image: null,
      previous: "upload.png",
    });
    await page.goto("/tags/flatbread");
    await expect(
      page.getByRole("heading", { name: "Flatbread", exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("term-image")).toHaveCount(0);
  });

  /**
   * The CLI's HTTP backend, against a real editor.
   *
   * `cliJson.test.ts` can only prove the *unreachable* case — a unit test has no
   * server — so this is the only place `--remote` is exercised end to end, and
   * it is worth the spawn: the backend hand-writes every URL, method and query
   * parameter in the route table, and a wrong one fails as a 404 rather than as
   * a type error.
   *
   * The spawned process never opens LMDB (`createHttpBackend` does not, and
   * `close()` is a no-op), so it cannot contend with the server for the content
   * environments the way a local CLI write would (T14).
   */
  test.describe("the CLI over --remote", () => {
    const cli = (args: string[], baseURL: string) =>
      execFileAsync(
        "pnpm",
        ["exec", "tsx", "cli/index.ts", "--remote", baseURL, ...args],
        {
          cwd: resolve(__dirname, "..", ".."),
          env: {
            ...process.env,
            RECIPE_API_TOKEN: token,
            /* Prove the write really went remote: no local directory at all. */
            CONTENT_DIRECTORY: "/nonexistent",
          },
        },
      );

    test("creates, reads and lists through the API", async ({
      baseURL,
      page,
    }) => {
      const group = await cli(
        [
          "group",
          "create",
          "--name",
          "Remote week",
          "--kind",
          "meal-plan",
          "--force",
          "--item",
          "ghost:Mon · Dinner",
          "--json",
        ],
        baseURL!,
      );
      const result = JSON.parse(group.stdout);
      expect(result.url).toBe(`/group/${result.slug}`);
      expect(result.warnings).toEqual(["Unknown recipe: ghost"]);
      /* Nothing about a stale editor: the server revalidated itself. */
      expect(group.stderr).not.toContain("is stale until");

      const listed = await cli(["group", "list", "--json"], baseURL!);
      expect(JSON.parse(listed.stdout).groups[0].slug).toBe(result.slug);

      const shown = await cli(
        ["group", "show", result.slug, "--json"],
        baseURL!,
      );
      expect(JSON.parse(shown.stdout).items[0].missing).toBe(true);

      /*
       * The 23a seats over the same wire. Both are new URLs in the route table
       * (`PATCH /api/group/<slug>`, `POST /api/featured`), which is exactly the
       * kind of hand-written string that fails as a 404 rather than as a type
       * error — so each is worth one round trip.
       */
      const updated = await cli(
        [
          "group",
          "update",
          result.slug,
          "--name",
          "Remote fortnight",
          "--json",
        ],
        baseURL!,
      );
      expect(JSON.parse(updated.stdout)).toMatchObject({
        slug: result.slug,
        url: `/group/${result.slug}`,
      });

      const featured = await cli(
        [
          "feature",
          "--group",
          result.slug,
          "--slug",
          "remote-feature",
          "--json",
        ],
        baseURL!,
      );
      expect(JSON.parse(featured.stdout)).toMatchObject({
        slug: "remote-feature",
        group: result.slug,
        url: "/featured-recipe/remote-feature",
      });

      /* And the page the server rendered agrees, with no reload in between. */
      await page.goto(`/group/${result.slug}`);
      await expect(
        page.getByRole("heading", { name: "Remote fortnight" }),
      ).toBeVisible();

      /* 47h: the newest plan is the plan panel's; Featured does not show it
       * twice, and the featured page lists it. */
      await page.goto("/featured-recipes");
      await expect(page.getByText("Remote fortnight").first()).toBeVisible();
      await page.goto("/");
      await expect(
        page
          .getByRole("region", { name: "On the plan" })
          .getByText("Remote fortnight"),
      ).toBeVisible();
    });

    test("uploads a term picture from a local file over --remote (32c)", async ({
      baseURL,
      request,
    }) => {
      /*
       * `term image --file` is read in the CLI's process and sent as multipart
       * to the new `PUT /api/taxonomies/tag/<slug>/image` — a hand-written URL
       * and body shape, so one round trip is worth it.
       */
      await request.post("/api/taxonomies/tag", {
        headers: auth(),
        data: { label: "Remote Bread" },
      });
      const set = await cli(
        [
          "term",
          "image",
          "remote-bread",
          "--file",
          fixturePath("images", "recipe-6-test-image.png"),
          "--json",
        ],
        baseURL!,
      );
      expect(JSON.parse(set.stdout)).toMatchObject({
        slug: "remote-bread",
        image: "recipe-6-test-image.png",
        url: "/tags/remote-bread",
      });
      const record = await request.get("/api/taxonomies/tag/remote-bread");
      expect((await record.json()).record.image).toBe(
        "recipe-6-test-image.png",
      );

      const cleared = await cli(
        ["term", "image", "remote-bread", "--clear", "--json"],
        baseURL!,
      );
      expect(JSON.parse(cleared.stdout)).toMatchObject({
        image: null,
        previous: "recipe-6-test-image.png",
      });
    });

    test("rehydrates a remote failure into the CLI's own exit code", async ({
      baseURL,
    }) => {
      await cli(
        ["group", "create", "--name", "Dupe", "--slug", "dupe", "--json"],
        baseURL!,
      );

      const conflict = await cli(
        ["group", "create", "--name", "Dupe", "--slug", "dupe", "--json"],
        baseURL!,
      ).catch((error) => error);
      /* 409 over the wire becomes exit 2, exactly as a local conflict does. */
      expect(conflict.code).toBe(2);
      expect(JSON.parse(conflict.stdout).error.code).toBe("slug_conflict");

      const missing = await cli(["show", "nope", "--json"], baseURL!).catch(
        (error) => error,
      );
      expect(missing.code).toBe(1);
      expect(JSON.parse(missing.stdout).error.code).toBe("not_found");
    });

    test("reads and rewinds the history over --remote", async ({
      baseURL,
      initializeContentGit,
    }) => {
      /*
       * The eight git URLs the HTTP backend hand-writes (23d/D23) — the same
       * failure mode as every other remote seat: a wrong path is a 404, not a
       * type error. Three of them are enough to prove the wiring, and the third
       * is the interesting one, because `git revert` over `--remote` is a write
       * whose *rebuild* happens on the server.
       *
       * `initializeContentGit` runs inside the test rather than in a
       * `beforeEach`, so the other remote cases keep the plain content
       * directory they were written against — and it still runs after
       * `createApiToken`, which writes inside the repo it initializes (T48).
       */
      await initializeContentGit();

      const status = await cli(["git", "status", "--json"], baseURL!);
      expect(JSON.parse(status.stdout).isRepo).toBe(true);

      const created = await cli(
        ["group", "create", "--name", "Remote git week", "--json"],
        baseURL!,
      );
      const { slug } = JSON.parse(created.stdout);

      const log = await cli(
        ["git", "log", "--type", "group", "--slug", slug, "--json"],
        baseURL!,
      );
      const { commits } = JSON.parse(log.stdout);
      expect(commits).toHaveLength(1);
      expect(commits[0].files).toEqual([`groups/data/${slug}/group.json`]);

      const reverted = await cli(
        ["git", "revert", commits[0].hash, "--yes", "--json"],
        baseURL!,
      );
      /* Five since 24c, when the registry gained the `tag-terms` records. */
      expect(JSON.parse(reverted.stdout).rebuilt).toHaveLength(5);

      const after = await cli(["group", "list", "--json"], baseURL!);
      expect(JSON.parse(after.stdout).total).toBe(0);
    });
  });

  /**
   * The git routes (23d).
   *
   * The only tests these eight routes have. `curationGit.test.ts` covers the
   * layer under them; what a route can get wrong on its own is the URL, the
   * `runtime = "nodejs"` declaration (T23 — without it Next tries the edge
   * runtime and `simple-git` cannot spawn), the auth gate, and whether
   * `onBulkChange` actually reaches the render cache. All four are only
   * observable against a running server.
   *
   * **`initializeContentGit` last.** `createApiToken` writes into
   * `test-content/users/`, which is *inside* the repository this initializes —
   * so minting the token afterwards would leave the tree dirty and every
   * revert and restore below would fail its `dirty_tree` preflight (T48).
   */
  test.describe("git", () => {
    test.beforeEach(async ({ initializeContentGit }) => {
      await initializeContentGit();
    });

    test("refuses the history without a token", async ({ request }) => {
      const anonymous = await request.get("/api/git/status");
      expect(anonymous.status()).toBe(401);
      expect((await anonymous.json()).error.code).toBe("unauthenticated");

      const status = await request.get("/api/git/status", { headers: auth() });
      expect(status.status()).toBe(200);
      expect(await status.json()).toMatchObject({
        isRepo: true,
        dirty: false,
      });
    });

    test("reverts a group creation and restores it, with no cache reload", async ({
      request,
      page,
    }) => {
      const created = await request.post("/api/groups", {
        headers: auth(),
        data: { name: "Git Week", kind: "meal-plan" },
      });
      expect(created.status()).toBe(201);
      const { slug } = await created.json();
      expect(slug).toBe("git-week");

      /* One commit, and the log knows which file it touched. */
      const log = await request.get(`/api/git/log?type=group&slug=${slug}`, {
        headers: auth(),
      });
      expect(log.status()).toBe(200);
      const { commits } = await log.json();
      expect(commits).toHaveLength(1);
      expect(commits[0].files).toEqual([`groups/data/${slug}/group.json`]);
      const rev = commits[0].hash;

      await page.goto(`/group/${slug}`);
      await expect(
        page.getByRole("heading", { name: "Git Week" }),
      ).toBeVisible();

      const reverted = await request.post("/api/git/revert", {
        headers: auth(),
        data: { hash: rev },
      });
      expect(reverted.status()).toBe(200);
      const revertBody = await reverted.json();
      expect(revertBody.commit).toBeTruthy();
      /* Five since 24c, when the registry gained the `tag-terms` records. */
      expect(revertBody.rebuilt).toHaveLength(5);

      /*
       * No `resetData`, no Maintenance → Reload: `ctx.onBulkChange` fired in
       * the process that owns the render cache (D20), which is the whole point
       * of the seat.
       */
      expect((await request.get(`/group/${slug}`)).status()).toBe(404);
      await page.goto("/groups");
      await expect(page.getByText("Git Week")).toHaveCount(0);

      const restored = await request.post("/api/git/restore", {
        headers: auth(),
        data: { type: "group", slug, rev },
      });
      expect(restored.status()).toBe(200);
      const restoreBody = await restored.json();
      expect(restoreBody.commit).toBeTruthy();
      expect(restoreBody.message).toContain(`Restore group ${slug} to `);

      await page.goto(`/group/${slug}`);
      await expect(
        page.getByRole("heading", { name: "Git Week" }),
      ).toBeVisible();
    });

    test("a term assign over N recipes is one commit, and one revert undoes it (F34)", async ({
      request,
    }) => {
      for (const name of ["Batch Naan", "Batch Pita"]) {
        const created = await request.post("/api/recipes", {
          headers: auth(),
          data: { name },
        });
        expect(created.status()).toBe(201);
      }

      const assigned = await request.post(
        "/api/taxonomies/tag/batch-bread/assign",
        { headers: auth(), data: { add: ["batch-naan", "batch-pita"] } },
      );
      expect(assigned.status()).toBe(200);
      expect((await assigned.json()).updated).toEqual([
        "batch-naan",
        "batch-pita",
      ]);

      const log = await request.get("/api/git/log?limit=1", {
        headers: auth(),
      });
      const [commit] = (await log.json()).commits;
      expect(commit.message).toBe("Assign term: batch-bread (+2 recipes)");
      /* Slug refs: the new term's record lands in the same commit. */
      expect([...commit.files].sort()).toEqual([
        "recipes/data/batch-naan/recipe.json",
        "recipes/data/batch-pita/recipe.json",
        "taxonomies/tag/data/batch-bread/term.json",
      ]);
      const status = await request.get("/api/git/status", { headers: auth() });
      expect((await status.json()).dirty).toBe(false);

      const reverted = await request.post("/api/git/revert", {
        headers: auth(),
        data: { hash: commit.hash },
      });
      expect(reverted.status()).toBe(200);
      const tagged = await request.get("/api/recipes?tag=batch-bread");
      expect((await tagged.json()).total).toBe(0);
    });

    test("answers a well-formed hash that names nothing with 422", async ({
      request,
    }) => {
      const bogus = await request.post("/api/git/revert", {
        headers: auth(),
        data: { hash: "0123456789abcdef" },
      });
      expect(bogus.status()).toBe(422);
      expect((await bogus.json()).error.code).toBe("bad_revision");

      /* And a hash that is not one at all never reaches git: 400. */
      const malformed = await request.post("/api/git/revert", {
        headers: auth(),
        data: { hash: "zzz" },
      });
      expect(malformed.status()).toBe(400);
      expect((await malformed.json()).error.code).toBe("validation");
    });
  });

  test("answers what is broken to a token, and to nobody else", async ({
    request,
    resetData,
    createApiToken,
  }) => {
    await resetData("three-recipes-groups");
    const token = await createApiToken();
    expect((await request.get("/api/content-health")).status()).toBe(401);

    const answered = await request.get("/api/content-health", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(answered.status()).toBe(200);
    const { scanned, problems } = await answered.json();
    expect(scanned.recipes).toBe(3);
    expect(problems).toContainEqual(
      expect.objectContaining({
        kind: "plan-row",
        slug: "week-of-may-4",
        fix: "/group/week-of-may-4/edit",
      }),
    );
  });
});
