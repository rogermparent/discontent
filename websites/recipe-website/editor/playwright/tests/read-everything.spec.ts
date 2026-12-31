import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";
import { standInChat } from "../fixtures/llm/standInModel";

/*
 * "Read everything with AI" (`docs/read-everything.md`): one read, one
 * review, one press that takes every part and saves. The models are a
 * stand-in on loopback (`fixtures/llm/standInModel.ts`, never a real one),
 * turned on through the TEST_MODE-only `/settings/test-llm`.
 */
let model: Server;
let modelUrl: string;

/** What each step uses, and what to measure out together. */
const USES = {
  steps: [
    {
      step: 1,
      lines: [1, 2, 3],
      groups: [{ name: "Dry mix", vessel: "large bowl", lines: [1, 2, 3] }],
    },
    {
      step: 2,
      lines: [4, 5],
      groups: [{ name: "Wet mix", vessel: "blender", lines: [4, 5] }],
    },
    { step: 3, lines: [] },
  ],
};

test.beforeAll(async () => {
  model = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      response.writeHead(200, { "content-type": "application/json" });
      if (request.url === "/api/chat") {
        response.end(
          JSON.stringify(
            standInChat(JSON.parse(Buffer.concat(chunks).toString()), {
              uses: USES,
            }),
          ),
        );
      } else {
        response.end(JSON.stringify({ models: [{ name: "qwen3:8b" }] }));
      }
    });
  });
  await new Promise<void>((resolve) =>
    model.listen(0, "127.0.0.1", () => resolve()),
  );
  modelUrl = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  model.closeAllConnections();
  await new Promise<void>((resolve) => model.close(() => resolve()));
});

async function useModel(request: APIRequestContext, url?: string) {
  const response = await request.get(
    url
      ? `/settings/test-llm?url=${encodeURIComponent(url)}`
      : "/settings/test-llm",
  );
  expect(response.ok()).toBe(true);
}

const SLUG = "one-read-tart";
const SAVE_WAIT = 45_000;

/** Flat lists, no times, no picture: most of what a read can add. */
async function writeTart(
  request: APIRequestContext,
  token: string,
  baseURL: string,
) {
  const response = await request.post("/api/recipes", {
    headers: { authorization: `Bearer ${token}` },
    data: {
      name: "One Read Tart",
      slug: SLUG,
      description: "Two parts.",
      ingredients: [
        "2 cups all-purpose flour",
        "1/4 cup sugar",
        "1/2 teaspoon salt",
        "2 eggs",
        "1 cup milk",
      ],
      instructions: [
        "Make the crust: in a large bowl, mix the flour, sugar and salt.",
        "Make the filling: in a blender, blend the eggs and milk.",
        "Pour into the crust and bake 25 minutes.",
      ],
      source: { url: new URL("/uploads/fill-bagels.html", baseURL).href },
    },
  });
  expect(response.status()).toBe(201);
}

async function stored(request: APIRequestContext) {
  return (await request.get(`/api/recipe/${SLUG}`)).json();
}

async function readEverything(page: Page) {
  await page.goto(`/recipe/${SLUG}/edit`);
  await fillSignInForm(page);
  await markdownEditorReady(page, "description");
  const button = page.getByRole("button", {
    name: "Read everything",
    exact: true,
  });
  await expectHydrated(button);
  await button.click();
  const review = page.getByTestId("read-all-review");
  await expect(review).toBeVisible({ timeout: 45_000 });
  return review;
}

const accept = (page: Page) =>
  page.getByRole("button", { name: /^Accept (all )?\d+ and save$/ });

test.describe("Read everything", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("importable-uploads");
  });

  test.afterEach(async ({ request }) => {
    await useModel(request);
  });

  test("two presses read every part and save them, on a phone @mobile", async ({
    page,
    request,
    baseURL,
    createApiToken,
  }, testInfo) => {
    test.slow();
    await useModel(request, modelUrl);
    await writeTart(request, await createApiToken(), baseURL!);
    const review = await readEverything(page);

    for (const part of ["page-image", "guess-times", "groups", "prep"]) {
      await expect(
        review.getByTestId(`read-all-part-${part}`).getByRole("checkbox"),
      ).toBeChecked();
    }
    await expect(review.getByTestId("read-all-part-prep")).toContainText(
      "Dry mix (large bowl): ",
    );
    /* A guess says so; the page's own words are not mixed up with it. */
    await expect(review.getByTestId("read-all-part-guess-times")).toContainText(
      "AI guess",
    );
    await expect(review.getByTestId("read-all-part-page-image")).toContainText(
      "From the page",
    );
    /* What replaces the recipe's own words starts left out. */
    await expect(
      review
        .getByTestId("read-all-part-other-instructions")
        .getByRole("checkbox"),
    ).not.toBeChecked();
    /* It fills the phone, and nothing runs off its side. */
    const width = page.viewportSize()!.width;
    expect(await review.boundingBox()).toMatchObject({ x: 0, width });
    expect(
      await review.evaluate((one) => one.scrollWidth - one.clientWidth),
    ).toBe(0);
    await expect(accept(page)).toBeInViewport({ ratio: 1 });
    await testInfo.attach("review-on-a-phone", {
      body: await page.screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });
    await expectNoViolations(page);
    await review.getByTestId("read-all-part-prep").scrollIntoViewIfNeeded();
    await testInfo.attach("review-on-a-phone-prep-groups", {
      body: await page.screenshot({ animations: "disabled" }),
      contentType: "image/png",
    });

    /* Nothing is stored before the accept. */
    expect((await stored(request)).cookTime ?? 0).toBe(0);
    await accept(page).click();
    await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`), {
      timeout: SAVE_WAIT,
    });

    const saved = await stored(request);
    expect(saved.description).toBe("Two parts.");
    expect([saved.prepTime, saved.cookTime]).toEqual([20, 17]);
    expect(saved.image).toBeTruthy();
    const [crust, filling] = saved.instructions;
    expect([crust.name, filling.name]).toEqual(["Crust", "Filling"]);
    expect(crust.instructions[0].prep).toEqual([
      { name: "Dry mix", note: "large bowl" },
    ]);
    expect(filling.instructions[0].prep).toEqual([
      { name: "Wet mix", note: "blender" },
    ]);
    const lines = saved.ingredients.map(
      (line: { ingredient: string }) => line.ingredient,
    );
    expect(lines[0]).toBe("Crust:");
    /* Two eggs are the stand-in's 100 g, the flour the table's. */
    expect(lines.find((line: string) => /eggs/.test(line))).toContain("100");
  });

  test("one part left out, the rest edited first, and Undo", async ({
    page,
    request,
    baseURL,
    createApiToken,
  }) => {
    test.slow();
    await useModel(request, modelUrl);
    await writeTart(request, await createApiToken(), baseURL!);
    const review = await readEverything(page);

    /* Put off, it waits behind a button. */
    await review.getByRole("button", { name: "Not now" }).click();
    await page.getByRole("button", { name: /^Review \d+ parts$/ }).click();
    await review.getByRole("checkbox", { name: /^Groups/ }).click();
    await review.getByRole("checkbox", { name: /^Picture/ }).click();
    await review.getByRole("button", { name: "Edit them first" }).click();
    await expect(review).toBeHidden();

    const form = page.locator("#recipe-form");
    await expect(form.getByTitle("Cook Time Minutes")).toHaveValue("17");
    await expect(form.locator('[name="instructions[0].text"]')).toHaveCount(1);
    expect((await stored(request)).cookTime ?? 0).toBe(0);

    /* Each field can still be put back. */
    await page
      .getByRole("button", { name: "Undo the change to the cook time" })
      .click();
    await expect(form.getByTitle("Cook Time Minutes")).toHaveValue("");

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`), {
      timeout: SAVE_WAIT,
    });
    const saved = await stored(request);
    expect(saved.prepTime).toBe(20);
    expect(saved.cookTime ?? 0).toBe(0);
    expect(saved.image).toBeFalsy();
    expect(saved.instructions[0].prep).toEqual([
      { name: "Dry mix", note: "large bowl" },
    ]);
  });

  test("after an import, one press more creates the recipe with all of it", async ({
    page,
    request,
    baseURL,
  }) => {
    test.slow();
    await useModel(request, modelUrl);
    await page.goto("/new-recipe");
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");
    const importButton = page.getByRole("button", {
      name: "Import",
      exact: true,
    });
    await expectHydrated(importButton);
    await page
      .getByLabel("Import from URL", { exact: true })
      .fill(new URL("/uploads/groups-tart.html", baseURL!).href);
    await importButton.click();
    await expect(page.locator('#recipe-form [name="name"]')).toHaveValue(
      "Grouped Lemon Tart",
      { timeout: 30_000 },
    );

    await page
      .getByRole("button", { name: "Read everything", exact: true })
      .click();
    const review = page.getByTestId("read-all-review");
    await expect(review.getByTestId("read-all-part-groups")).toContainText(
      "From the page",
      { timeout: 45_000 },
    );
    await page
      .getByRole("button", {
        name: /^Accept (all )?\d+ and create the recipe$/,
      })
      .click();
    await expect(page).toHaveURL(/\/recipe\/grouped-lemon-tart$/, {
      timeout: SAVE_WAIT,
    });
    const saved = await (
      await request.get("/api/recipe/grouped-lemon-tart")
    ).json();
    expect(
      saved.instructions.map((entry: { name?: string }) => entry.name),
    ).toEqual(["Crust", "Filling"]);
  });
});
