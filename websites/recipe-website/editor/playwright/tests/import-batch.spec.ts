import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";
import { standInChat } from "../fixtures/llm/standInModel";

/*
 * 62m: "Import several links" — drop in links, import them in turn on the
 * server, and see which need you. The `importable-uploads` fixture serves
 * its own pages under /uploads (loopback, so nothing waits 15 s):
 *
 * - `picker-stew.html` — the page's own recipe data: saved.
 * - `batch-lentil-stew.html` — no recipe data, read by a stand-in local
 *   model on loopback (never a real one; on for this server process through
 *   the TEST_MODE-only `/settings/test-llm`, off after each test): held.
 * - `picker-soup.html` — its slug is a recipe from elsewhere: held, with
 *   a free slug offered.
 * - `linked-butter.html` — a technique page: skipped, never read.
 *
 * A held link opens in the form with its reading; saved there, its row
 * reads Imported.
 */
let model: Server;
let modelUrl: string;

test.beforeAll(async () => {
  model = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      response.writeHead(200, { "content-type": "application/json" });
      if (request.url === "/api/chat") {
        response.end(
          JSON.stringify(
            standInChat(JSON.parse(Buffer.concat(chunks).toString())),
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

test.describe("Import several links (62m)", () => {
  test.beforeEach(async ({ request, resetData, writeSettings }) => {
    await resetData("importable-uploads");
    await writeSettings({});
    await useModel(request, modelUrl);
  });

  test.afterEach(async ({ request }) => {
    await useModel(request);
  });

  test("imports in turn, holds what needs you with why, and a held one saved from the form reads Imported", async ({
    page,
    baseURL,
    request,
    createApiToken,
  }) => {
    /* A recipe from elsewhere already has Picker Soup's slug. */
    const token = await createApiToken();
    const made = await request.post("/api/recipes", {
      headers: { authorization: `Bearer ${token}` },
      data: {
        name: "Picker Soup",
        ingredients: ["1 cup broth"],
        instructions: ["Heat."],
      },
    });
    expect(made.status()).toBe(201);

    const at = (file: string) => new URL(`/uploads/${file}`, baseURL!).href;
    await page.goto("/import/batch");
    await fillSignInForm(page);
    const links = page.getByLabel("Links", { exact: true });
    await expectHydrated(links);
    await links.fill(
      [
        `Tonight: ${at("picker-stew.html")},`,
        `- ${at("batch-lentil-stew.html")}`,
        at("picker-soup.html"),
        `(${at("linked-butter.html")})`,
        at("picker-stew.html"),
      ].join("\n"),
    );
    await expect(page.getByTestId("link-batch-count")).toHaveText(
      "4 links · 1 repeated, left out",
    );
    await expect(
      page.getByTestId("link-batch-preview").locator("li"),
    ).toHaveCount(4);
    await expectNoViolations(page);

    await page
      .getByRole("button", { name: "Import 4 links", exact: true })
      .click();
    await expect(page).toHaveURL(/\/import\/batch\/[0-9A-Z]{26}$/);
    const batchUrl = page.url();

    /* One polite summary line; the rows settle on their own. */
    const counts = page.getByTestId("link-batch-counts");
    await expect(counts).toHaveAttribute("aria-live", "polite");
    await expect(counts).toHaveText("1 imported · 2 need you · 1 skipped", {
      timeout: 60_000,
    });
    await expect(page.getByTestId("link-batch-status")).toHaveAttribute(
      "data-status",
      "done",
    );

    /* What needs you comes first, each with why. */
    const rows = page.getByTestId("link-batch-row");
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(0)).toHaveAttribute("data-state", "needs-you");
    await expect(rows.nth(0)).toContainText("Batch Lentil Stew");
    /* Read by the stand-in (its lines), not "found no recipe on it". */
    await expect(rows.nth(0).getByTestId("link-batch-reason")).toContainText(
      "read by qwen3:8b — check its reading",
    );
    await expect(rows.nth(1)).toHaveAttribute("data-state", "needs-you");
    await expect(rows.nth(1).getByTestId("link-batch-reason")).toContainText(
      "“picker-soup” is taken by “Picker Soup”",
    );
    await expect(rows.nth(2)).toHaveAttribute("data-state", "imported");
    await expect(
      rows.nth(2).getByRole("link", { name: "Open picker-stew" }),
    ).toHaveAttribute("href", "/recipe/picker-stew");
    await expect(rows.nth(3)).toHaveAttribute("data-state", "skipped");
    await expect(rows.nth(3).getByTestId("link-batch-reason")).toContainText(
      "no recipe data",
    );
    /* Each row's live words stay quiet: only the summary is a live region. */
    await expect(
      page.getByTestId("link-batch-rows").locator("[aria-live]"),
    ).toHaveCount(0);
    await expectNoViolations(page);

    /* The masthead says links need you. */
    await page.reload();
    /* Review 8: the shown chip (desktop or phone), named exactly. */
    await expect(
      page.getByTestId("links-need-you-chip").filter({ visible: true }),
    ).toHaveAccessibleName("2 links need you", { timeout: 30_000 });

    /* Open the model-read one in the form, with its reading; save it. */
    /* Review 7: each row's actions are named for their link. */
    await expect(
      rows.nth(1).getByRole("button", {
        name: "Skip link 3, Picker Soup",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      rows.nth(0).getByRole("link", { name: /^Job for link 2, / }),
    ).toBeVisible();
    await rows
      .nth(0)
      .getByRole("link", {
        name: /^Open in the form: link 2, Batch Lentil Stew/,
      })
      .click();
    await expect(page).toHaveURL(/\/new-recipe\?batch=[0-9A-Z]{26}&link=2$/);
    const formUrl = page.url();
    await markdownEditorReady(page, "description");
    await expect(page.getByTestId("from-batch")).toContainText(
      "From your batch of links (link 2)",
    );
    const form = page.locator("#recipe-form");
    await expect(form.locator('[name="name"]')).toHaveValue(
      /Batch Lentil Stew/,
    );
    await expect(form.locator('[name="source.url"]')).toHaveValue(
      at("batch-lentil-stew.html"),
    );
    /* The model's reading fills the lines, not just the page's title. */
    await expect(
      form.locator('[name="ingredients[0].ingredient"]'),
    ).toHaveValue(/cup lentils$/);
    await page
      .getByRole("button", { name: "Create recipe", exact: true })
      .click();
    await expect(page).toHaveURL(/\/recipe\/batch-lentil-stew$/);
    await expect(page.getByLabel("Multiply")).toBeVisible({
      timeout: 10_000,
    });

    /* Back at the batch: the row reads Imported, from the form. */
    await page.goto(batchUrl);
    await expect(counts).toHaveText("2 imported · 1 needs you · 1 skipped");
    const saved = page.locator(
      '[data-testid="link-batch-row"][data-state="imported"]',
      { hasText: "Saved from the form." },
    );
    await expect(saved).toHaveCount(1);

    /* A reopened tab of that link: settled, nothing to create twice. */
    await page.goto(formUrl);
    await expect(page.getByTestId("from-batch")).toHaveAttribute(
      "data-settled",
      "imported",
    );
    await expect(page.getByTestId("from-batch")).toContainText(
      "Link 2 of your batch is imported",
    );

    /* And the batch is listed, to come back to. */
    await page.goto("/import/batch");
    await expect(page.getByTestId("link-batches").locator("li")).toHaveCount(1);
    await expect(page.getByTestId("link-batches")).toContainText(
      "2 imported · 1 needs you · 1 skipped",
    );
  });
});
