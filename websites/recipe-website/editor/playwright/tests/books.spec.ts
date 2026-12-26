import { createServer, type Server } from "http";
import { readFileSync } from "fs";
import type { AddressInfo } from "net";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectNoViolations } from "../support/a11y";
import { fillSignInForm } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectPageFits } from "../support/pageWidth";
import { fixturePath } from "../support/tasks";
import { sentPhotoKey, standInChat } from "../fixtures/llm/standInModel";

/*
 * `/books`: paper cookbooks, searched by their own indexes. The book and its
 * index are made up. A stand-in model on loopback (`photo-import.spec.ts` has
 * the same one) reads the photo.
 */
const FAR = { timeout: 20_000 };

const INDEX = `Beans
  black, soup, 112
  white, stew, 98, 101
Braised short ribs, 214
Buns, cinnam[?]n, 13`;

const PHOTO = fixturePath("photos", "oat-cookie-card.jpg");

let model: Server;
let modelUrl: string;

test.beforeAll(async () => {
  const transcripts = { [await sentPhotoKey(readFileSync(PHOTO))]: INDEX };
  model = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify(
          request.url === "/api/chat"
            ? standInChat(JSON.parse(Buffer.concat(chunks).toString()), {
                transcripts,
              })
            : { models: [{ name: "qwen3:8b" }] },
        ),
      );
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

async function useModel(request: APIRequestContext, on: boolean) {
  const query = on
    ? `?${new URLSearchParams({ url: modelUrl, vision: "stand-in" })}`
    : "";
  expect((await request.get(`/settings/test-llm${query}`)).ok()).toBe(true);
}

/** A book on the shelf, open on its own page. */
async function addBook(page: Page, title: string) {
  const add = page.getByRole("button", { name: "Add book" });
  await expectHydrated(add);
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Author (optional)").fill("A. Nobody");
  await add.click();
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible(FAR);
}

test.describe("Your cookbooks", () => {
  test.beforeEach(async ({ page, resetData, initializeContentGit }) => {
    await resetData("importable-uploads");
    await initializeContentGit();
    await page.goto("/books");
    await expect(page).toHaveURL(/\/login\?redirectTo=/);
    await fillSignInForm(page);
    await expect(
      page.getByRole("heading", { level: 1, name: "Your cookbooks" }),
    ).toBeVisible();
  });

  test.afterEach(async ({ request }) => useModel(request, false));

  test("a pasted index is searched for a dish and its page", async ({
    page,
  }) => {
    await expectNoViolations(page);
    await addBook(page, "The Made-up Kitchen");

    /* No model here, so pasting is open and photos are not offered. */
    await expect(page.getByLabel("Photos of the index")).toHaveCount(0);
    await page.getByLabel("Index text").fill(INDEX);
    await page.getByRole("button", { name: "Add these lines" }).click();
    await expect(page.getByText("4 lines added")).toBeVisible(FAR);
    const lines = page.getByTestId("book-line");
    await expect(lines).toHaveCount(4);
    await expect(lines.first()).toContainText("Buns, cinnam[?]n");
    await expectNoViolations(page);

    await page
      .getByRole("button", { name: "Fix Buns, cinnam[?]n, page 13" })
      .click();
    const fix = page.getByRole("form", { name: /^Fix/ });
    await fix.getByLabel("Dish").fill("Buns, cinnamon");
    await fix.getByRole("button", { name: "Save" }).click();
    await expect(lines.filter({ hasText: "Buns, cinnamon" })).toBeVisible(FAR);
    await expect(lines.filter({ hasText: "check" })).toHaveCount(0);

    await page
      .getByRole("main")
      .getByRole("link", { name: "Your cookbooks" })
      .click();
    await page.getByLabel("Search your cookbooks").fill("short ribs, braised");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    const hit = page.getByTestId("book-hit");
    await expect(hit).toHaveCount(1, FAR);
    await expect(hit).toContainText("Braised short ribs");
    await expect(hit).toContainText("page 214 in The Made-up Kitchen");
    await expect(page).toHaveURL(/\/books\?q=/);
    await expectNoViolations(page);
    await page.setViewportSize({ width: 360, height: 780 });
    await expectPageFits(page, "/books?q=");
  });

  test("a photo is read by the free reader, with the page free to close", async ({
    page,
    request,
  }) => {
    await useModel(request, true);
    await addBook(page, "Photographed");
    await expect(page.getByRole("radio", { name: /^Free/ })).toBeChecked();
    await expect(page.getByRole("radio", { name: /^Claude/ })).toBeDisabled();
    await page.getByLabel("Photos of the index").setInputFiles(PHOTO);
    await page.getByRole("button", { name: "Read the photo" }).click();
    const readings = page.getByTestId("index-readings");
    await expect(readings).toContainText("oat-cookie-card.jpg", FAR);
    await expect(readings).toContainText("4 lines added, 1 to check", FAR);
    await expect(page.getByTestId("book-line")).toHaveCount(4);
    await expectNoViolations(page);
    await page.setViewportSize({ width: 360, height: 780 });
    await expectPageFits(page, "/books/<id>");

    /* The way from a line to cooking it: the photo import, already open. */
    await page.goto("/new-recipe?start=photo");
    await expect(
      page.getByRole("radio", { name: "Photo", exact: true }),
    ).toBeChecked();
    await expect(page.getByLabel("Add photos of the recipe")).toBeVisible();
  });
});
