import { readFileSync } from "node:fs";
import { test, expect, type Page } from "../support/test";
import {
  chooseOption,
  fillSignInForm,
  signIn,
  deleteWithConfirm,
  openPlanMenu,
  markdownEditorReady,
  searchFor,
} from "../support/helpers";
import { fixturePath } from "../support/tasks";
import { expectHydrated } from "../support/hydration";

/** The client search pipeline has to fetch and index before a query resolves. */
const SEARCH_TIMEOUT = 20_000;

// Direct-child cards only, matching the search specs — a card's matched
// ingredient lines would otherwise be counted as extra list items.
const searchCards = (page: Page) =>
  page.getByTestId("recipe-list").locator("> li");

/**
 * Groups: meal plans and collections (22b).
 *
 * The `three-recipes-groups` fixture is `three-recipes` plus two seeded groups,
 * one of which deliberately lists a recipe that does not exist — nothing
 * rewrites `items[].recipe` when a recipe moves (D3), so a dangling item is an
 * ordinary state and the fixture carries one rather than making each test
 * manufacture it.
 */
test.describe("Groups", () => {
  test.describe("reading", () => {
    test("lists both seeded groups with their kind and count", async ({
      page,
      resetData,
    }) => {
      await resetData("three-recipes-groups");
      await page.goto("/groups");

      await expect(
        page.getByRole("heading", { name: "Plans", exact: true }),
      ).toBeVisible();

      const cards = page.getByTestId("group-list").getByRole("listitem");
      await expect(cards).toHaveCount(2);

      // Newest first: May 4 before May 1.
      await expect(cards.nth(0).getByText("Week of May 4")).toBeVisible();
      await expect(cards.nth(0).getByText("Meal plan")).toBeVisible();
      await expect(cards.nth(0).getByTestId("group-item-count")).toHaveText(
        "3 recipes",
      );

      await expect(
        cards.nth(1).getByText("Weeknight Favourites"),
      ).toBeVisible();
      await expect(cards.nth(1).getByText("Collection")).toBeVisible();
      await expect(cards.nth(1).getByTestId("group-item-count")).toHaveText(
        "2 recipes",
      );
    });

    test("shows a group's items in order, dangling one included", async ({
      page,
      resetData,
    }) => {
      await resetData("three-recipes-groups");
      await page.goto("/group/week-of-may-4");

      await expect(
        page.getByRole("heading", { name: "Week of May 4" }),
      ).toBeVisible();
      await expect(page.getByTestId("group-kind")).toHaveText("Meal plan");

      const items = page.getByTestId("group-item");
      await expect(items).toHaveCount(3);
      /* 43p1: a label is its rows' heading, above them. */
      await expect(page.getByTestId("group-item-label").first()).toHaveText(
        "Mon · Dinner",
      );
      await expect(items.nth(0)).toContainText("First Recipe");
      await expect(items.nth(0)).toContainText("Leftovers for lunch");
      await expect(items.nth(1)).toContainText("Second Recipe");

      /*
       * The dangling row. It renders rather than disappearing: losing a day out
       * of a meal plan silently would be the worse failure, and there is no
       * write that could have repaired the slug.
       */
      await expect(page.getByTestId("group-item-missing")).toHaveText(
        "Recipe not found: missing-recipe",
      );

      await page.getByRole("link", { name: "First Recipe" }).click();
      await expect(page).toHaveURL(/\/recipe\/first-recipe$/);
    });

    test("shows Appears in on a recipe, newest group first, with its label", async ({
      page,
      resetData,
    }) => {
      await resetData("three-recipes-groups");
      await page.goto("/recipe/first-recipe");

      const appearsIn = page.getByTestId("appears-in");
      await expect(appearsIn).toBeVisible();

      const entries = appearsIn.getByTestId("appears-in-item");
      await expect(entries).toHaveCount(2);
      await expect(entries.nth(0)).toContainText("Week of May 4");
      await expect(entries.nth(0)).toContainText("Mon · Dinner");
      await expect(entries.nth(1)).toContainText("Weeknight Favourites");

      await appearsIn.getByRole("link", { name: "Week of May 4" }).click();
      await expect(page).toHaveURL(/\/group\/week-of-may-4$/);
    });

    test("renders no Appears in when the aggregate has never been folded", async ({
      page,
      resetData,
    }) => {
      /*
       * `three-recipes` predates groups entirely, so the read answers `null`
       * rather than an empty map — the state every existing content directory
       * is in until something writes a group. It has to read as "in no group",
       * not as an empty section with a heading and nothing under it.
       */
      await resetData("three-recipes");
      await page.goto("/recipe/second-recipe");
      await expect(page.getByTestId("appears-in")).toHaveCount(0);
      await expect(page.getByText("Appears in")).toHaveCount(0);
    });

    test("renders a group's items as recipe cards, in order", async ({
      page,
      resetData,
    }) => {
      /*
       * 22f turned the item list into a grid of the same cards the recipe grids
       * draw — a collection is something you read, and a column of blue names
       * carries no image, date or tags to recognise a recipe by. What must not
       * change is the markup the rest of the suite counts on: the cards live in
       * a `group-item` list of their own and the page still does not answer to
       * `recipe-list`, which a dozen specs resolve unscoped.
       */
      await resetData("three-recipes-groups");
      await page.goto("/group/week-of-may-4");

      await expect(page.getByTestId("recipe-list")).toHaveCount(0);

      const items = page.getByTestId("group-item");
      await expect(items).toHaveCount(3);

      // Each resolved row's one link opens the recipe; its label heads it.
      await expect(page.getByTestId("group-item-label").first()).toHaveText(
        "Mon · Dinner",
      );
      await expect(items.nth(0).getByRole("link")).toHaveAttribute(
        "href",
        "/recipe/first-recipe",
      );
      await expect(items.nth(1).getByRole("link")).toHaveAttribute(
        "href",
        "/recipe/second-recipe",
      );
      // …and the dangling one keeps its slot rather than leaving a hole.
      await expect(items.nth(2).getByTestId("group-item-missing")).toHaveText(
        "Recipe not found: missing-recipe",
      );
      await expect(items.nth(2).getByRole("link")).toHaveCount(0);
    });

    test("shows an empty state for a corpus with no groups", async ({
      page,
      resetData,
    }) => {
      await resetData("three-recipes");
      await page.goto("/groups");

      await expect(page.getByText("No plans yet")).toBeVisible();
      await expect(page.getByTestId("group-list")).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: "Browse all recipes" }),
      ).toBeVisible();
    });
  });

  /**
   * 22f: the ways a reader *arrives* at a group. Groups shipped in 22b with no
   * entry point but the raw URL, a ⌘K row and a member recipe's "Appears in".
   */
  test.describe("discovery", () => {
    test("the masthead links to Plans on every page", async ({
      page,
      resetData,
    }) => {
      await resetData("three-recipes-groups");
      await page.goto("/");

      /* "Plans" since the usability pass (U2); still `/groups`. */
      const link = page
        .getByRole("banner")
        .getByRole("link", { name: "Plans", exact: true });
      await expect(link).toBeVisible();
      await link.click();
      await expect(page).toHaveURL(/\/groups$/);

      // It is a *default* nav item, so it is there with no menu configured and
      // on a corpus that has no groups in it at all.
      await resetData("three-recipes");
      await page.goto("/recipe/first-recipe");
      await expect(
        page.getByRole("banner").getByRole("link", { name: "Plans" }),
      ).toBeVisible();
    });

    test("the homepage's plan panel shows the newest group and links to the rest", async ({
      page,
      resetData,
    }) => {
      await resetData("three-recipes-groups");
      await page.goto("/");

      /*
       * The newest group — the head page of `pagination:groups:by-date`, as
       * `/groups` reads it — in the right rail's "On the plan" since 42f.
       */
      const plans = page.getByRole("region", {
        name: "On the plan",
        exact: true,
      });
      await expect(plans.getByTestId("plans-strip-latest")).toContainText(
        "Week of May 4",
      );

      await plans.getByRole("link", { name: "All plans" }).click();
      await expect(page).toHaveURL(/\/groups$/);
    });

    test("the homepage shows no plan panel when there are none", async ({
      page,
      resetData,
    }) => {
      /*
       * Every group surface on the homepage renders *nothing* on a corpus
       * with no groups.
       */
      await resetData("three-recipes");
      await page.goto("/");

      await expect(
        page.getByRole("region", { name: "On the plan", exact: true }),
      ).toHaveCount(0);
      await expect(page.getByRole("link", { name: "All plans" })).toHaveCount(
        0,
      );
    });

    test("'Search within this group' narrows the search to its members", async ({
      page,
      resetData,
    }) => {
      await resetData("three-recipes-groups");
      await page.goto("/group/weeknight-favourites");

      await page.getByTestId("group-search-link").click();
      await expect(page).toHaveURL(/\?q=group%3Aweeknight-favourites/);

      // Exactly the collection's two members, and nothing else in the corpus.
      await expect(searchCards(page)).toHaveCount(2, {
        timeout: SEARCH_TIMEOUT,
      });
      const names = await searchCards(page)
        .getByRole("heading")
        .allTextContents();
      expect(names.map((name) => name.trim()).sort()).toEqual([
        "First Recipe",
        "Third Recipe",
      ]);

      // The term is visible in the field and as a chip — a `group:` search is
      // an ordinary query the reader can go on editing, not a hidden mode.
      await expect(page.getByLabel("Search recipes")).toHaveValue(
        "group:weeknight-favourites",
      );
      await expect(
        page.getByTestId("query-chips").getByTestId("query-chip-face"),
      ).toHaveText(["group:weeknight-favourites"]);
    });
  });

  /**
   * Group thumbnails: *the group's own image › first usable member thumbnail ›
   * placeholder icon*. 22g shipped the last two rungs, 22h the first.
   *
   * The member fallback is a render-time read rather than a borrowed index
   * value, because borrowing it would mean following `items[].recipe` — the
   * array reference the engine cannot address (D3/F32). The group's own image
   * *is* on the index (D14), which is why a card that has one costs no group
   * read and why the client-rendered `/search` cards can draw it at all.
   *
   * The fixture is built to separate the two: `week-of-may-4` carries its own
   * picture and lists three recipes with no photos between them, so it can only
   * be showing its own; `weeknight-favourites` carries none, so it is the
   * group the member walk and the placeholder are proved on.
   */
  test.describe("thumbnails", () => {
    /** `week-of-may-4`'s own picture, as the transform serves it. */
    const OWN_IMAGE =
      /^\/image\/uploads\/group\/week-of-may-4\/uploads\/recipe-6-test-image-alternate\.png\/.*\.webp$/;
    /** The same file, uploaded to `weeknight-favourites` by the form. */
    const WEEKNIGHT_OWN_IMAGE =
      /^\/image\/uploads\/group\/weeknight-favourites\/uploads\/recipe-6-test-image-alternate\.png\/.*\.webp$/;
    /** Third Recipe's photo, borrowed by the group that lists it. */
    const MEMBER_IMAGE =
      /^\/image\/uploads\/recipe\/third-recipe\/uploads\/recipe-6-test-image\.png\/.*\.webp$/;

    /** Cards on `/groups` and in the homepage section, newest first. */
    const groupCards = (page: Page) =>
      page.getByTestId("group-list").getByRole("listitem");

    const alternateImageFile = () => ({
      name: "recipe-6-test-image-alternate.png",
      mimeType: "image/png",
      buffer: readFileSync(
        fixturePath("images", "recipe-6-test-image-alternate.png"),
      ),
    });

    async function uploadImageToThirdRecipe(page: Page) {
      await page.goto("/recipe/third-recipe/edit");
      await fillSignInForm(page);
      await markdownEditorReady(page, "description");

      await page.getByLabel("Image", { exact: true }).setInputFiles({
        name: "recipe-6-test-image.png",
        mimeType: "image/png",
        buffer: readFileSync(fixturePath("images", "recipe-6-test-image.png")),
      });
      await page.getByRole("button", { name: "Save", exact: true }).click();
      /*
       * Wait for the *redirect*, not for a heading — the edit page's own
       * "Editing Recipe: Third Recipe" satisfies a substring name match, so
       * gating on the heading returns while the URL is still `/edit` and the
       * next `goto` aborts the write in flight. The commit and the tag calls
       * are the last thing a write does, so that leaves the image on disk with
       * `item:recipes:third-recipe` never fired — which reads exactly like a
       * broken invalidation (T19). `recipe-item-records.spec.ts` documents the
       * same trap, and this is the second seat to fall into it.
       */
      await page.waitForURL((url) => url.pathname === "/recipe/third-recipe");
      await expect(
        page.getByRole("heading", { level: 1, name: "Third Recipe" }),
      ).toBeVisible();
    }

    /** Submit the group form and wait for the redirect to the group (T19). */
    async function submitGroupForm(page: Page, slug: string) {
      await page.getByRole("button", { name: "Submit", exact: true }).click();
      await page.waitForURL((url) => url.pathname === `/group/${slug}`);
    }

    test("draws the group's own image, and the placeholder for a group without one", async ({
      page,
      resetData,
    }) => {
      await resetData("three-recipes-groups");
      await page.goto("/groups");

      await expect(groupCards(page)).toHaveCount(2);
      const week = groupCards(page).nth(0);
      await expect(week).toContainText("Week of May 4");
      await expect(week.getByTestId("group-thumbnail")).toHaveAttribute(
        "data-group-image",
        "own",
      );
      /*
       * `locator("img")`, not `getByRole("img")`: a group thumbnail is
       * decorative since 41f (`alt=""`, the card link names it), and an empty
       * alt takes the image out of the accessibility tree.
       */
      await expect(
        week.getByTestId("group-thumbnail").locator("img"),
      ).toHaveAttribute("src", OWN_IMAGE);
      /*
       * The other card is the control: no image of its own, and no member with
       * a photo either, so it is still the placeholder 22g shipped.
       */
      await expect(
        groupCards(page).nth(1).getByTestId("group-thumbnail-placeholder"),
      ).toBeVisible();

      // And the group's own page shows it full width, above the description.
      await page.goto("/group/week-of-may-4");
      await expect(
        page.getByTestId("group-image").getByRole("img"),
      ).toHaveAttribute("src", OWN_IMAGE);

      await page.goto("/group/weeknight-favourites");
      await expect(page.getByTestId("group-image")).toHaveCount(0);
    });

    test("a member's photo becomes the thumbnail of the group that has none", async ({
      page,
      resetData,
    }) => {
      await resetData("three-recipes-groups");
      await uploadImageToThirdRecipe(page);

      /*
       * `weeknight-favourites` lists first-recipe then third-recipe, so the
       * walk passes the imageless one and stops at this. `week-of-may-4` is
       * untouched by a recipe write and goes on showing its own picture, which
       * is what makes this a *precedence* assertion rather than "some card
       * gained an image".
       */
      await page.goto("/groups");
      await expect(
        groupCards(page)
          .nth(0)
          .getByTestId("group-thumbnail")
          .locator("img")
          .first(),
      ).toHaveAttribute("src", OWN_IMAGE);
      const weeknight = groupCards(page).nth(1);
      await expect(weeknight).toContainText("Weeknight Favourites");
      await expect(weeknight.getByTestId("group-thumbnail")).toHaveAttribute(
        "data-group-image",
        "member",
      );
      await expect(
        weeknight.getByTestId("group-thumbnail").locator("img").first(),
      ).toHaveAttribute("src", MEMBER_IMAGE);

      await page.goto("/");
      /*
       * And the homepage's featured group card — the homepage lists no group
       * cards of its own since the usability pass (2026-10-15) — which is the
       * surface with no group write behind it at all: nothing about
       * `featured-weeknight` changed, and the card is fresh because the read
       * is tagged `item:recipes:third-recipe`.
       */
      await expect(
        page
          .getByTestId("featured-group-card")
          .getByTestId("group-thumbnail")
          .locator("img"),
      ).toHaveAttribute("src", MEMBER_IMAGE);
    });

    test("an uploaded group image outranks the member photo, and removing it hands the slot back", async ({
      page,
      resetData,
    }) => {
      await resetData("three-recipes-groups");
      // Both rungs available at once: this group now has a member with a photo.
      await uploadImageToThirdRecipe(page);

      await page.goto("/group/weeknight-favourites/edit");
      await markdownEditorReady(page, "description");
      await page
        .getByLabel("Image", { exact: true })
        .setInputFiles(alternateImageFile());
      await submitGroupForm(page, "weeknight-favourites");

      await expect(
        page.getByTestId("group-image").getByRole("img"),
      ).toHaveAttribute("src", WEEKNIGHT_OWN_IMAGE);

      /* Every surface the group appears on, including the two featured ones. */
      await page.goto("/groups");
      const weeknightCard = () => groupCards(page).nth(1);
      await expect(
        weeknightCard().getByTestId("group-thumbnail"),
      ).toHaveAttribute("data-group-image", "own");
      await expect(
        weeknightCard().getByTestId("group-thumbnail").locator("img").first(),
      ).toHaveAttribute("src", WEEKNIGHT_OWN_IMAGE);

      await page.goto("/");
      await expect(
        page
          .getByTestId("featured-group-card")
          .getByTestId("group-thumbnail")
          .locator("img"),
      ).toHaveAttribute("src", WEEKNIGHT_OWN_IMAGE);

      await page.goto("/featured-recipe/featured-weeknight");
      await expect(
        page.getByTestId("group-thumbnail").locator("img"),
      ).toHaveAttribute("src", WEEKNIGHT_OWN_IMAGE);

      /*
       * And back down a rung. "Remove Image" clears the file and the record's
       * `image`, so the walk runs again and finds the member photo that was
       * there the whole time — the state the precedence claims, read backwards.
       */
      await page.goto("/group/weeknight-favourites/edit");
      await markdownEditorReady(page, "description");
      await page.getByLabel("Remove Image").check();
      await submitGroupForm(page, "weeknight-favourites");

      await expect(page.getByTestId("group-image")).toHaveCount(0);

      await page.goto("/groups");
      await expect(
        weeknightCard().getByTestId("group-thumbnail"),
      ).toHaveAttribute("data-group-image", "member");
      await expect(
        weeknightCard().getByTestId("group-thumbnail").locator("img").first(),
      ).toHaveAttribute("src", MEMBER_IMAGE);
    });

    test("a search result card shows the group's own image, or the placeholder", async ({
      page,
      resetData,
    }) => {
      await resetData("three-recipes-groups");
      /*
       * `/groups` first, deliberately: a `/search` card is client-rendered and
       * only rebuilds the URL of a variant the *server* has already written, so
       * the server card has to have rendered once. That is the same assumption
       * the recipe search cards make, at the same 400×600 (fact 4).
       */
      await page.goto("/groups");
      await expect(
        groupCards(page)
          .nth(0)
          .getByTestId("group-thumbnail")
          .locator("img")
          .first(),
      ).toBeVisible();

      await page.goto("/search");
      await searchFor(page, "week of may");
      const groupResults = page.getByTestId("group-results");
      await expect(groupResults.getByRole("listitem")).toHaveCount(1, {
        timeout: SEARCH_TIMEOUT,
      });
      await expect(groupResults.locator("img")).toHaveAttribute(
        "src",
        OWN_IMAGE,
      );

      /*
       * The group with no picture of its own gets the placeholder here rather
       * than its member's photo: the member walk is a server-side read, and the
       * corpus carries the group's own image and nothing else (D14). Deferred:
       * a precomputed thumbnail on the corpus.
       */
      await searchFor(page, "weeknight");
      const weeknightCard = groupResults.getByRole("listitem").first();
      await expect(weeknightCard).toContainText("Weeknight Favourites", {
        timeout: SEARCH_TIMEOUT,
      });
      await expect(
        weeknightCard.getByTestId("group-thumbnail-placeholder"),
      ).toBeVisible();
    });
  });

  test.describe("creating from a recipe", () => {
    test("carries the recipe through sign-in and into the first row", async ({
      page,
      resetData,
      baseURL,
    }) => {
      await resetData("three-recipes");
      // Signed out, the recipe page no longer offers its Group link (43a), so
      // go to that link's target: it lands on the sign-in form — with the
      // preselection preserved in `redirectTo`, which is the whole point.
      await page.goto("/group/new?recipe=first-recipe");
      await fillSignInForm(page);

      await expect(page).toHaveURL(baseURL + "/group/new?recipe=first-recipe");
      await expect(page.getByText("Selected: First Recipe")).toBeVisible();

      // The description is a Lexical island; gate on it before typing anywhere
      // in the form, so the first keystroke is not swallowed mid-hydration.
      await markdownEditorReady(page, "description");

      await page.getByLabel("Name").fill("My Week");
      await chooseOption(page, page.getByLabel("Kind"), "Meal plan");
      await page
        .getByTestId("group-item-row")
        .first()
        .getByLabel("Label")
        .fill("Mon · Dinner");
      await page.getByRole("button", { name: "Submit", exact: true }).click();

      await expect(page).toHaveURL(baseURL + "/group/my-week");
      await expect(
        page.getByRole("heading", { name: "My Week" }),
      ).toBeVisible();
      await expect(page.getByTestId("group-kind")).toHaveText("Meal plan");
      await expect(page.getByTestId("group-item")).toHaveCount(1);

      // And the inverse index the recipe view reads is already right.
      await page.goto("/recipe/first-recipe");
      await expect(page.getByTestId("appears-in")).toContainText("My Week");
      await expect(page.getByTestId("appears-in")).toContainText(
        "Mon · Dinner",
      );
    });

    test("adds and removes item rows", async ({ page, resetData, baseURL }) => {
      await resetData("three-recipes");
      await page.goto("/group/new?recipe=first-recipe");
      await fillSignInForm(page);
      await expect(page.getByText("Selected: First Recipe")).toBeVisible();
      await markdownEditorReady(page, "description");

      await page.getByRole("button", { name: "Add recipe" }).click();
      await page.getByRole("button", { name: "Add recipe" }).click();
      await expect(page.getByTestId("group-item-row")).toHaveCount(3);

      // Removing the *middle* row is the case a positional key would get wrong:
      // it renumbers the rows below it, and a remount would drop the first
      // row's fetched "Selected: First Recipe".
      await page.getByRole("button", { name: "Remove recipe 2" }).click();
      await expect(page.getByTestId("group-item-row")).toHaveCount(2);
      await expect(page.getByText("Selected: First Recipe")).toBeVisible();

      /*
       * The surviving added row is left empty, and the parse drops it rather
       * than failing: the picker starts empty and "Add recipe" appends another
       * empty one, so a blank row is a user who changed their mind, not an
       * error. `FormData` cannot carry an empty array either (T11), which is
       * what `items: z.array(...).default([])` is for.
       */
      await page.getByLabel("Name").fill("Just One");
      await page.getByRole("button", { name: "Submit", exact: true }).click();

      await expect(page).toHaveURL(baseURL + "/group/just-one");
      await expect(page.getByTestId("group-item")).toHaveCount(1);
      await expect(page.getByTestId("group-item").first()).toContainText(
        "First Recipe",
      );
    });
  });

  test.describe("tagging", () => {
    /*
     * The group form's chips (24b/T13). Since 45a it draws the recipe form's
     * tag picker (`TagChips` and `TagField`), driven here by a plain
     * `useState` because this form is uncontrolled `FormData` — so the
     * accessible names ("Add a tag", "Remove tag midweek") are the recipe
     * form's, which is what these locators rely on.
     */
    test("adds a tag on create, and the detail page shows it", async ({
      page,
      resetData,
      baseURL,
    }) => {
      await resetData("three-recipes");
      await page.goto("/group/new");
      await fillSignInForm(page);
      await markdownEditorReady(page, "description");

      await page.getByLabel("Name").fill("Fast Ones");
      const input = page.getByLabel("Add a tag");
      await input.fill("midweek");
      await input.press("Enter");
      await expect(
        page.getByRole("button", { name: "Remove tag midweek" }),
      ).toBeVisible();

      await page.getByRole("button", { name: "Submit", exact: true }).click();
      await expect(page).toHaveURL(baseURL + "/group/fast-ones");

      const chip = page
        .getByLabel("Tags")
        .getByRole("link", { name: "midweek", exact: true });
      await expect(chip).toHaveAttribute("href", "/tags/midweek");

      /* And the write reached the derived record the tag page reads. */
      await page.goto("/tags/midweek");
      await expect(
        page.getByTestId("group-list").getByRole("listitem"),
      ).toHaveCount(1);
    });

    test("removing the last chip clears the group's tags", async ({
      page,
      resetData,
      baseURL,
    }) => {
      await resetData("three-recipes-groups");
      await page.goto("/group/weeknight-favourites/edit");
      await fillSignInForm(page);
      await markdownEditorReady(page, "description");

      await page.getByRole("button", { name: "Remove tag midweek" }).click();
      await page.getByRole("button", { name: "Submit", exact: true }).click();
      await expect(page).toHaveURL(baseURL + "/group/weeknight-favourites");
      /*
       * The whole row goes, not just the chip — and it is the row that is
       * asserted, because a member recipe on this page still carries the term
       * and still draws a chip on its card.
       */
      await expect(page.getByLabel("Tags")).toHaveCount(0);

      /* The term still exists — a recipe carries it — but lists no group. */
      await page.goto("/tags/midweek");
      await expect(page.getByTestId("group-list")).toHaveCount(0);
      await expect(searchCards(page)).toHaveCount(1);
    });
  });

  test.describe("editing", () => {
    test.beforeEach(async ({ page, resetData }) => {
      await resetData("three-recipes-groups");
      await page.goto("/group/week-of-may-4/edit");
      await fillSignInForm(page);
      await markdownEditorReady(page, "description");
    });

    test("re-labels an item, and the detail page shows it", async ({
      page,
      baseURL,
    }) => {
      const firstRow = page.getByTestId("group-item-row").first();
      await expect(firstRow.getByText("Selected: First Recipe")).toBeVisible();

      await firstRow.getByLabel("Label").clear();
      await firstRow.getByLabel("Label").fill("Sun · Lunch");
      await page.getByRole("button", { name: "Submit", exact: true }).click();

      await expect(page).toHaveURL(baseURL + "/group/week-of-may-4");
      await expect(page.getByTestId("group-item-label").first()).toHaveText(
        "Sun · Lunch",
      );

      // The aggregate moved, so the recipe view's label moved with it.
      await page.goto("/recipe/first-recipe");
      await expect(page.getByTestId("appears-in")).toContainText("Sun · Lunch");
    });

    /*
     * Epic 32, D4: a recipe row's multiplier, from the form. Zero is refused
     * above the rows; "1/2" badges the row "½×" and puts `?scale=` on its
     * link. A sub-group row has no Scale field (none in this plan).
     */
    test("scales an item: refuses zero, then badges ½× and links ?scale", async ({
      page,
      baseURL,
    }) => {
      const firstRow = page.getByTestId("group-item-row").first();
      await expect(firstRow.getByText("Selected: First Recipe")).toBeVisible();

      await firstRow.getByLabel("Scale", { exact: true }).fill("0");
      await page.getByRole("button", { name: "Submit", exact: true }).click();
      await expect(
        page.getByText("Scale must be a positive number, like 2, 1/2 or 1.5"),
      ).toBeVisible();
      await expect(page).toHaveURL(baseURL + "/group/week-of-may-4/edit");

      await firstRow.getByLabel("Scale", { exact: true }).fill("1/2");
      await page.getByRole("button", { name: "Submit", exact: true }).click();
      await expect(page).toHaveURL(baseURL + "/group/week-of-may-4");

      const items = page.getByTestId("group-item");
      await expect(items.nth(0).getByTestId("group-item-scale")).toHaveText(
        "Scale ½×",
      );
      await expect(items.nth(0).getByRole("link")).toHaveAttribute(
        "href",
        "/recipe/first-recipe?scale=1%2F2",
      );
      /* The unscaled row is untouched. */
      await expect(items.nth(1).getByTestId("group-item-scale")).toHaveCount(0);
      await expect(items.nth(1).getByRole("link")).toHaveAttribute(
        "href",
        "/recipe/second-recipe",
      );

      /* And the form reads it back. */
      await page.goto("/group/week-of-may-4/edit");
      await expect(
        page
          .getByTestId("group-item-row")
          .first()
          .getByLabel("Scale", { exact: true }),
      ).toHaveValue("1/2");
    });

    test("names the dangling slug in the picker rather than looking empty", async ({
      page,
    }) => {
      /*
       * Before 22b the field rendered its empty "Select Recipe" state while the
       * hidden input went on submitting the slug — so an edit that touched
       * nothing looked like it had cleared the row.
       */
      await expect(
        page
          .getByTestId("group-item-row")
          .nth(2)
          .getByTestId("recipe-select-missing"),
      ).toHaveText("Selected: missing-recipe (recipe not found)");
    });
  });

  /**
   * A scaled plan item, end to end (epic 32, D4): written over the API (the
   * shorthand and `POST …/items`), badged on the group page, and opened from
   * there with `?scale=` already applied to the recipe's quantities.
   *
   * On `importable-uploads`, an empty corpus, because the fixture recipes
   * have no ingredients to scale; the recipe is created here with one.
   */
  test.describe("a scaled plan item", () => {
    test("badges the row, links ?scale=2, and the recipe opens doubled", async ({
      page,
      request,
      resetData,
      createApiToken,
    }) => {
      await resetData("importable-uploads");
      const token = await createApiToken();
      const auth = { authorization: `Bearer ${token}` };

      expect(
        (
          await request.post("/api/recipes", {
            headers: auth,
            data: {
              name: "Scaled Naan",
              slug: "scaled-naan",
              ingredients: ["2 cups flour"],
              recipeYield: '<Multiplyable baseNumber="4" /> naan',
            },
          })
        ).status(),
      ).toBe(201);
      expect(
        (
          await request.post("/api/groups", {
            headers: auth,
            data: {
              name: "Scaled week",
              slug: "scaled-week",
              items: ["scaled-naan:Mon · Dinner@2"],
            },
          })
        ).status(),
      ).toBe(201);

      /* The route validates the scale before writing, and stores a good one. */
      const zero = await request.post("/api/group/scaled-week/items", {
        headers: auth,
        data: { recipe: "scaled-naan", scale: "0" },
      });
      expect(zero.status()).toBe(400);
      expect((await zero.json()).error.issues[0].path).toBe("scale");
      const half = await request.post("/api/group/scaled-week/items", {
        headers: auth,
        data: { recipe: "scaled-naan", label: "Tue · Lunch", scale: "1/2" },
      });
      expect(half.status()).toBe(200);

      await page.goto("/group/scaled-week");
      const items = page.getByTestId("group-item");
      await expect(items).toHaveCount(2);
      await expect(items.nth(0).getByTestId("group-item-scale")).toHaveText(
        "Scale 2×",
      );
      await expect(items.nth(1).getByTestId("group-item-scale")).toHaveText(
        "Scale ½×",
      );
      await expect(items.nth(0).getByRole("link")).toHaveAttribute(
        "href",
        "/recipe/scaled-naan?scale=2",
      );

      await items.nth(0).getByRole("link").click();
      await expect(page).toHaveURL(/\/recipe\/scaled-naan\?scale=2$/);
      await expect(page.getByLabel("Multiply")).toHaveValue("2");
      await expect(page.getByText("4 cups flour")).toBeVisible();
      await expect(page.getByText("8 naan")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Double batch" }),
      ).toHaveAttribute("aria-pressed", "true");

      /* The reader can still change it. */
      await page.getByRole("button", { name: "Single batch" }).click();
      await expect(page.getByText("2 cups flour")).toBeVisible();

      /* An invalid `?scale` is ignored: the page stays at the reader's 1×. */
      await page.goto("/recipe/scaled-naan?scale=0");
      await expect(page.getByText("2 cups flour")).toBeVisible();
      await expect(page.getByLabel("Multiply")).toHaveValue("1");
      await page.goto("/recipe/scaled-naan?scale=lots");
      await expect(page.getByText("4 naan")).toBeVisible();
      await expect(page.getByLabel("Multiply")).toHaveValue("1");

      /* A fraction works too. */
      await page.goto("/recipe/scaled-naan?scale=1%2F2");
      await expect(page.getByLabel("Multiply")).toHaveValue("1/2");
      await expect(page.getByText("1 cups flour")).toBeVisible();
    });
  });

  /**
   * Nested groups (23c): a collection whose first item is a meal plan.
   *
   * The `nested-groups` fixture is `three-recipes-groups` plus `spring-menus`,
   * which holds `week-of-may-4` (labelled "Week 1") and `third-recipe`. That
   * shape is what makes the thumbnail case a *precedence* assertion rather than
   * "something rendered": the sub-group carries its own picture and the
   * collection carries none, so a card that shows one can only have borrowed it
   * from the child.
   */
  test.describe("nesting", () => {
    test.beforeEach(async ({ resetData }) => {
      await resetData("nested-groups");
    });

    test("renders a sub-group as a group card, and counts it apart", async ({
      page,
    }) => {
      await page.goto("/group/spring-menus");

      const items = page.getByTestId("group-item");
      await expect(items).toHaveCount(2);

      const nested = page.getByTestId("group-item-group");
      await expect(nested).toHaveCount(1);
      await expect(nested).toContainText("Week of May 4");
      /* 43p1: a sub-plan row says what it is and how much is in it. */
      await expect(nested).toContainText("plan · 3 recipes");
      await expect(page.getByTestId("group-item-label").first()).toHaveText(
        "Week 1",
      );
      await expect(items.nth(1)).toContainText("Third Recipe");

      /* It opens in place, through its own sub-plans (`walkGroupRecipes`). */
      const show = nested.getByRole("button", { name: "Show its recipes" });
      await expectHydrated(show);
      await show.click();
      await expect(
        page.getByRole("list", { name: "In Week of May 4" }).getByRole("link"),
      ).toHaveText(["First Recipe", "Second Recipe"]);

      /* The count names both kinds, and only when there is a second one. */
      await expect(page.getByText("1 recipe, 1 plan")).toBeVisible();

      /*
       * The featured-card silhouette wraps its whole body in one link and
       * stamps no testid on it (unlike `List/Group`'s `group-card-link`), so
       * the row is reached by role — which is also what a reader does.
       */
      await nested.getByRole("link").first().click();
      await expect(page).toHaveURL(/\/group\/week-of-may-4$/);
      await expect(page.getByTestId("group-item")).toHaveCount(3);
    });

    test("shows a group's own Appears in, and leaves the recipe's direct", async ({
      page,
    }) => {
      await page.goto("/group/week-of-may-4");
      const appearsIn = page.getByTestId("appears-in");
      await expect(appearsIn).toBeVisible();
      const entries = appearsIn.getByTestId("appears-in-item");
      await expect(entries).toHaveCount(1);
      await expect(entries.nth(0)).toContainText("Spring Menus");
      await expect(entries.nth(0)).toContainText("Week 1");

      /* A group in no group renders nothing at all, as a recipe does. */
      await page.goto("/group/weeknight-favourites");
      await expect(page.getByTestId("appears-in")).toHaveCount(0);

      /*
       * And Appears-in stays **direct** (D16): first-recipe is in the meal plan
       * which is in the collection, and the collection is not on its list.
       */
      await page.goto("/recipe/first-recipe");
      const recipeAppearsIn = page.getByTestId("appears-in");
      await expect(recipeAppearsIn).toContainText("Week of May 4");
      await expect(recipeAppearsIn).not.toContainText("Spring Menus");
    });

    test("lists three groups, with the parent borrowing its child's picture", async ({
      page,
    }) => {
      await page.goto("/groups");

      const cards = page.getByTestId("group-list").getByRole("listitem");
      await expect(cards).toHaveCount(3);
      await expect(cards.nth(0)).toContainText("Spring Menus");
      await expect(cards.nth(1)).toContainText("Week of May 4");
      await expect(cards.nth(2)).toContainText("Weeknight Favourites");

      await expect(cards.nth(0).getByTestId("group-item-count")).toHaveText(
        "1 recipe, 1 plan",
      );

      /*
       * The thumbnail walk descends: Spring Menus has no picture of its own, so
       * it takes the first candidate that has one — the sub-group's, which is
       * why the src is an `uploads/group/week-of-may-4` path while the rung is
       * still "member" (D18).
       */
      const thumbnail = cards.nth(0).getByTestId("group-thumbnail");
      await expect(thumbnail).toHaveAttribute("data-group-image", "member");
      await expect(thumbnail.locator("img").first()).toHaveAttribute(
        "src",
        /^\/image\/uploads\/group\/week-of-may-4\/uploads\/recipe-6-test-image-alternate\.png\/.*\.webp$/,
      );
    });

    test("`group:` search reaches the nested plan's recipes", async ({
      page,
    }) => {
      await page.goto("/group/spring-menus");
      await page.getByTestId("group-search-link").click();
      await expect(page).toHaveURL(/\?q=group%3Aspring-menus/);

      /*
       * Third Recipe is the collection's own; First and Second are inside the
       * meal plan. Transitive membership is the whole point of the corpus's
       * second pass (D18) — a direct read would answer with one card.
       */
      await expect(searchCards(page)).toHaveCount(3, {
        timeout: SEARCH_TIMEOUT,
      });
      const names = await searchCards(page)
        .getByRole("heading")
        .allTextContents();
      expect(names.map((name) => name.trim()).sort()).toEqual([
        "First Recipe",
        "Second Recipe",
        "Third Recipe",
      ]);
    });

    test("the edit form carries the sub-group row through a re-save", async ({
      page,
      baseURL,
    }) => {
      await page.goto("/group/spring-menus/edit");
      await fillSignInForm(page);
      await markdownEditorReady(page, "description");

      /*
       * A group picker since epic 31, seeded with what is on disk and
       * *submitted*: an unrelated edit must not silently delete the sub-group.
       */
      const groupRow = page.getByTestId("group-item-group-row");
      await expect(groupRow).toHaveCount(1);
      await expect(groupRow.getByLabel("Plan 1", { exact: true })).toHaveValue(
        "week-of-may-4",
      );
      await expect(
        page.getByRole("button", { name: "Remove plan 1" }),
      ).toBeVisible();

      await groupRow.getByLabel("Label").clear();
      await groupRow.getByLabel("Label").fill("Week One");
      await page.getByRole("button", { name: "Submit", exact: true }).click();

      await expect(page).toHaveURL(baseURL + "/group/spring-menus");
      await expect(page.getByTestId("group-item-group")).toHaveCount(1);
      await expect(page.getByTestId("group-item-label").first()).toHaveText(
        "Week One",
      );
    });

    test("removing the sub-group row drops it and the child's Appears in", async ({
      page,
      baseURL,
    }) => {
      await page.goto("/group/spring-menus/edit");
      await fillSignInForm(page);
      await markdownEditorReady(page, "description");

      await page.getByRole("button", { name: "Remove plan 1" }).click();
      await expect(page.getByTestId("group-item-group-row")).toHaveCount(0);
      await page.getByRole("button", { name: "Submit", exact: true }).click();

      await expect(page).toHaveURL(baseURL + "/group/spring-menus");
      await expect(page.getByTestId("group-item-group")).toHaveCount(0);
      await expect(page.getByTestId("group-item")).toHaveCount(1);

      await page.goto("/group/week-of-may-4");
      await expect(page.getByTestId("appears-in")).toHaveCount(0);
    });
  });

  /*
   * "Add plan" (epic 31): the form can nest a group, and the server action
   * runs the curation seat's cycle check before the generic write.
   */
  test.describe("adding a sub-group from the form", () => {
    test.beforeEach(async ({ resetData }) => {
      await resetData("nested-groups");
    });

    test("adds a group row and nests the group", async ({ page, baseURL }) => {
      await page.goto("/group/new");
      await fillSignInForm(page);
      await markdownEditorReady(page, "description");

      await page.getByLabel("Name").fill("Summer Menus");
      await page.getByRole("button", { name: "Add plan" }).click();
      const groupRow = page.getByTestId("group-item-group-row");
      await expect(groupRow).toHaveCount(1);
      const picker = groupRow.getByLabel("Plan 2", { exact: true });
      await expect(
        picker.locator("option", { hasText: "Week of May 4" }),
      ).toHaveCount(1);
      await picker.selectOption("week-of-may-4");
      await page.getByRole("button", { name: "Submit", exact: true }).click();

      await expect(page).toHaveURL(baseURL + "/group/summer-menus");
      await expect(page.getByTestId("group-item-group")).toHaveCount(1);
      await expect(page.getByTestId("group-item-group")).toContainText(
        "Week of May 4",
      );
    });

    test("a name another plan has is offered a free address (R42)", async ({
      page,
      baseURL,
    }) => {
      await page.goto("/group/new?recipe=first-recipe");
      await fillSignInForm(page);
      await markdownEditorReady(page, "description");
      await page.getByLabel("Name").fill("Week of May 4");
      await page.getByRole("button", { name: "Submit", exact: true }).click();

      await expect(page.locator("#missing-fields-error")).toHaveText(
        'A plan with the address "week-of-may-4" already exists.',
      );
      await page
        .getByRole("button", { name: "Save it at /group/week-of-may-4-2" })
        .click();
      await expect(page).toHaveURL(baseURL + "/group/week-of-may-4-2");
      /* What was typed and picked came along. */
      await expect(
        page.getByRole("heading", { name: "Week of May 4" }),
      ).toBeVisible();
      await expect(page.getByTestId("group-item")).toContainText(
        "First Recipe",
      );
    });

    test("refuses a group that would contain itself", async ({
      page,
      baseURL,
    }) => {
      /* `spring-menus` already holds `week-of-may-4`. */
      await page.goto("/group/week-of-may-4/edit");
      await fillSignInForm(page);
      await markdownEditorReady(page, "description");

      await page.getByRole("button", { name: "Add plan" }).click();
      const picker = page
        .getByTestId("group-item-group-row")
        .last()
        .locator("select");
      await expect(
        picker.locator("option", { hasText: "Spring Menus" }),
      ).toHaveCount(1);
      await picker.selectOption("spring-menus");
      await page.getByRole("button", { name: "Submit", exact: true }).click();

      await expect(
        page.getByText(/put a plan inside itself/).first(),
      ).toBeVisible();
      await expect(page).toHaveURL(baseURL + "/group/week-of-may-4/edit");
    });
  });

  test.describe("deleting", () => {
    test("removes the group, its page, and its Appears in entries", async ({
      page,
      resetData,
      request,
      baseURL,
    }) => {
      await resetData("three-recipes-groups");
      await page.goto("/group/week-of-may-4");
      await expect(
        page.getByRole("heading", { name: "Week of May 4" }),
      ).toBeVisible();
      await signIn(page);

      await openPlanMenu(page);
      await deleteWithConfirm(page, "group");

      await expect(page).toHaveURL(baseURL + "/groups");
      await expect(page.getByText("Week of May 4")).toHaveCount(0);

      const response = await request.get("/group/week-of-may-4");
      expect(response.status()).toBe(404);

      await page.goto("/recipe/first-recipe");
      const appearsIn = page.getByTestId("appears-in");
      await expect(appearsIn).toContainText("Weeknight Favourites");
      await expect(appearsIn).not.toContainText("Week of May 4");

      // Second Recipe was only in the deleted plan, so its block goes entirely.
      await page.goto("/recipe/second-recipe");
      await expect(page.getByTestId("appears-in")).toHaveCount(0);
    });
  });
});

test.describe("Groups @mobile", () => {
  test("the hamburger sheet lists Plans too", async ({ page, resetData }) => {
    // The sheet renders the `SITE_NAV` items the phone tab bar leaves out
    // (U2), so this is the one assertion that proves the mobile half did not
    // get left behind when a default item was added.
    await resetData("three-recipes-groups");
    await page.goto("/");
    await page.getByRole("button", { name: "Open menu" }).click();

    const sheet = page.getByRole("dialog");
    const link = sheet.getByRole("link", { name: "Plans", exact: true });
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/groups$/);
  });
});
