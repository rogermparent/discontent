import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../support/test";
import {
  fillSignInForm,
  markdownEditorReady,
  signIn,
} from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";
import { standInChat } from "../fixtures/llm/standInModel";

/*
 * 61a: which model reads an import — the form's "Read with" (Auto / Local
 * / Claude, beside "Re-read with AI") and Settings › Tools' "AI model for
 * imports", the default it starts from. A stand-in local model on loopback
 * (never a real one), turned on for this server process through
 * `/settings/test-llm` and off again after each test; the suite sets no
 * Claude key (T18's rule), so Claude shows disabled, saying why. The
 * Claude path itself is `test/importModel.test.ts`'s, with stand-ins.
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

const SCONES = [
  "Model Scones",
  "2 cups flour",
  "3/4 cup cream",
  "1 tbsp sugar",
  "",
  "Stir everything together. Bake at 425°F for 15 minutes.",
].join("\n");

test.describe("AI model for imports (61a)", () => {
  test.beforeEach(async ({ request, resetData, writeSettings }) => {
    await resetData("importable-uploads");
    await writeSettings({});
    await useModel(request, modelUrl);
  });

  test.afterEach(async ({ request, writeSettings }) => {
    await useModel(request);
    await writeSettings({});
  });

  test("the form reads with Auto by default, Claude off with why; a pick is the job's model.choose", async ({
    page,
  }) => {
    await page.goto("/new-recipe");
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");

    const choice = page.getByTestId("import-model");
    await expect(page.getByRole("group", { name: "Read with" })).toBeVisible();
    await expect(
      choice.getByRole("radio", { name: "Auto", exact: true }),
    ).toBeChecked();
    await expect(choice.getByRole("radio", { name: /^Claude/ })).toBeDisabled();
    await expect(page.getByTestId("import-model-why-claude")).toContainText(
      "Claude is off: no Claude API key in this editor (RECIPE_LLM_CLAUDE_API_KEY",
    );
    /* What Auto does here, with no Claude to send it to. */
    await expect(choice).toContainText(
      "Auto: the local model (no Claude key here to send it to when the GPU is busy).",
    );
    /* Beside "Re-read with AI": how the two read together. */
    await expect(choice).toContainText("“Re-read with AI” says whether");
    await expectNoViolations(page);

    /* Pasted text, read with the local model picked by hand. */
    await page.getByRole("radio", { name: "Text", exact: true }).check();
    const local = page
      .getByTestId("import-model")
      .getByRole("radio", { name: /^Local/ });
    await expectHydrated(local);
    await local.check();
    await expect(local).toBeChecked();
    await page.getByLabel("Recipe text", { exact: true }).fill(SCONES);
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await expect(page.locator('#recipe-form [name="name"]')).toHaveValue(
      "Model Scones",
      { timeout: 15_000 },
    );

    /* The job's first step says which model and why. */
    const panel = page.getByTestId("import-progress");
    await panel.getByText(/\d+ steps?/).click();
    const chosen = panel.locator('[data-step="model.choose"]');
    await expect(chosen).toHaveAttribute("data-status", "ok");
    await expect(chosen).toContainText("Model: local (qwen3:8b)");
    await expect(chosen).toContainText("Local was chosen");
    /* No Claude call: no Claude line. */
    await expect(page.getByTestId("import-claude-cost")).toHaveCount(0);
  });

  test("Settings › Tools sets the default the form starts from, Claude off with why", async ({
    page,
  }) => {
    await page.goto("/");
    await signIn(page);
    await page.goto("/settings/tools");
    const card = page.getByTestId("import-model-setting");
    const local = card.getByRole("radio", { name: /^Local/ });
    await expectHydrated(local);
    await expect(
      card.getByRole("radio", { name: "Auto", exact: true }),
    ).toBeChecked();
    await expect(card.getByRole("radio", { name: /^Claude/ })).toBeDisabled();
    await expect(
      page.getByTestId("import-model-default-why-claude"),
    ).toContainText("RECIPE_LLM_CLAUDE_API_KEY");
    await expect(card.getByRole("button", { name: "Save" })).toBeDisabled();
    await expect(page.getByTestId("claude-spend")).toContainText(
      "No Claude spend in the jobs kept here",
    );
    /* 65d: the month's running total, beside it. */
    await expect(page.getByTestId("claude-spend-month")).toHaveText(
      /^No Claude spend in \w+ \d{4}( \(.*\))?\.$/,
    );

    await local.check();
    await card.getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("import-model-status")).toHaveText(
      "Saved: imports read with Local unless one asks otherwise.",
    );
    await expect(card.getByRole("button", { name: "Save" })).toBeDisabled();
    await expectNoViolations(page);

    /* The form starts from it. */
    await page.goto("/new-recipe");
    await markdownEditorReady(page, "description");
    await expect(
      page.getByTestId("import-model").getByRole("radio", { name: /^Local/ }),
    ).toBeChecked();

    /* And a reload of Settings keeps it. */
    await page.goto("/settings/tools");
    await expect(
      page
        .getByTestId("import-model-setting")
        .getByRole("radio", { name: /^Local/ }),
    ).toBeChecked();
  });

  /* 61b: the other AI tasks' default, beside imports', saved on its own. */
  test("Settings › Tools › AI model for other tasks: Auto by default, Claude off with why, saved apart from imports'", async ({
    page,
  }) => {
    await page.goto("/");
    await signIn(page);
    await page.goto("/settings/tools");
    const card = page.getByTestId("task-model-setting");
    const local = card.getByRole("radio", { name: /^Local/ });
    await expectHydrated(local);
    await expect(
      card.getByRole("radio", { name: "Auto", exact: true }),
    ).toBeChecked();
    await expect(card.getByRole("radio", { name: /^Claude/ })).toBeDisabled();
    await expect(
      page.getByTestId("task-model-default-why-claude"),
    ).toContainText("RECIPE_LLM_CLAUDE_API_KEY");
    await expect(card.getByRole("button", { name: "Save" })).toBeDisabled();

    await local.check();
    await card.getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("task-model-status")).toHaveText(
      "Saved: the other AI tasks use Local unless one asks otherwise.",
    );
    await expectNoViolations(page);

    /* A reload keeps it; then Auto again, for the specs after this one. */
    await page.goto("/settings/tools");
    const again = page.getByTestId("task-model-setting");
    await expectHydrated(again.getByRole("radio", { name: /^Local/ }));
    await expect(again.getByRole("radio", { name: /^Local/ })).toBeChecked();
    await again.getByRole("radio", { name: "Auto", exact: true }).check();
    await again.getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("task-model-status")).toHaveText(
      "Saved: the other AI tasks use Auto unless one asks otherwise.",
    );
  });
});
