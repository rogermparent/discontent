import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";
import {
  NOT_SHORTBREADS,
  SHORTBREADS,
} from "../../../../../test/support/shortbreads";

/*
 * "Compare my millionaire shortbreads" on `/curator`, from the job to the
 * recipe's own line, over real runs on a stand-in Ollama on loopback (never a
 * real model) and made-up recipes. The set is shown first and changed; the
 * comparison is read on a phone; every difference leads to a line that is
 * there. `/search` and `/compare` bring recipes to the same set.
 */

/** What the stand-in says of a recipe, and the line it says it from. */
const SAYS: Readonly<Record<string, readonly (readonly [string, RegExp])[]>> = {
  "Salted Caramel Millionaire Bars": [
    [
      "Its caramel is sugar cooked with cream, so it sets by temperature and wants a thermometer.",
      /thermometer|245/,
    ],
  ],
  "Brown Butter Millionaire's Shortbread": [
    ["Browning the butter first gives a nuttier base.", /brown.*butter|nutty/i],
    ["Rice flour keeps it sandy.", /rice flour/i],
  ],
  "Easy Millionaire Shortbread": [
    [
      "The caramel is made in the microwave, with no pan to stir.",
      /microwave/i,
    ],
  ],
  "Caramel Slice": [
    ["The coconut goes in the base, so it is chewy.", /coconut/i],
  ],
  "Caramel Shortbread Bars": [
    ["Corn syrup stands in for golden syrup.", /corn syrup/i],
  ],
};

interface Asked {
  format?: { properties?: Record<string, unknown> };
  messages: { role: string; content?: string }[];
}

/** The records in a prompt: each heading, its name, and its lines. */
function recordsIn(user: string) {
  return user
    .split(/^## /m)
    .slice(1)
    .map((block) => {
      const [, id, name] = /^(R\d+): (.+?)(?: \(the most usual\))?$/m.exec(
        block,
      )!;
      const lines = [
        ...block.matchAll(/^\W*(?:R\d+\.)?([is]\d+)\W+(.*)$/gm),
      ].map(([, line, text]) => ({ line, text }));
      return { id, name, lines };
    });
}

function answer({ format, messages }: Asked): unknown {
  const user = messages.filter(({ role }) => role === "user").at(-1)!.content!;
  const wants = format?.properties ?? {};
  if ("names" in wants)
    return { names: ["caramel shortbread", "caramel slice"] };
  if ("verdicts" in wants) {
    return {
      verdicts: [...user.matchAll(/^## (\S+)$/gm)].map(([, slug]) =>
        slug in SHORTBREADS
          ? { slug, verdict: "fit", why: "Shortbread, caramel and chocolate." }
          : { slug, verdict: "no", why: "It has no caramel layer." },
      ),
    };
  }
  if ("shared" in wants) {
    const [typical] = recordsIn(user);
    return {
      shared: [
        {
          text: "A baked shortbread base, a layer of caramel, and melted chocolate on top.",
          lines: typical.lines
            .filter(({ text }) => /chocolate|condensed/i.test(text))
            .slice(0, 2)
            .map(({ line }) => `${typical.id}.${line}`),
        },
      ],
      ways: [],
    };
  }
  return {
    records: recordsIn(user).map(({ id, name, lines }) => ({
      record: id,
      claims: (SAYS[name] ?? []).flatMap(([text, from]) => {
        const line = lines.find((each) => from.test(each.text))?.line;
        return line ? [{ text, lines: [line] }] : [];
      }),
    })),
  };
}

let model: Server;
let modelUrl: string;

test.beforeAll(async () => {
  model = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      response.writeHead(200, { "content-type": "application/json" });
      if (request.url !== "/api/chat") {
        response.end(JSON.stringify({ models: [{ name: "qwen3:8b" }] }));
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString()) as Asked;
      response.end(
        JSON.stringify({
          model: "qwen3:8b",
          message: { role: "assistant", content: JSON.stringify(answer(body)) },
          done: true,
          done_reason: "stop",
          prompt_eval_count: 900,
          eval_count: 12,
        }),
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

async function useModel(request: APIRequestContext, url?: string) {
  const query = url ? `?url=${encodeURIComponent(url)}` : "";
  const response = await request.get(`/settings/test-llm${query}`);
  expect(response.ok()).toBe(true);
}

/** Signed in, with the made-up recipes saved. */
async function signInWithRecipes(page: Page) {
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
  for (const [slug, { date: _, ...recipe }] of Object.entries({
    ...SHORTBREADS,
    ...NOT_SHORTBREADS,
  })) {
    const response = await page.request.post("/api/recipes", {
      data: { ...recipe, slug },
    });
    expect(response.ok(), `${slug}: ${await response.text()}`).toBe(true);
  }
}

/** Axe with the chrome released (41f's Tf2): see `compare.spec`. */
async function expectAccessible(page: Page) {
  await page.evaluate(() => {
    document.documentElement.dataset.stickyChrome = "off";
  });
  await page.mouse.move(0, 0);
  await expectNoViolations(page);
}

const FIRST_VISIT = 30_000;
const RUN = 30_000;

test.describe("Comparing a dish's versions with the curator", () => {
  test.beforeEach(async ({ resetData, request }) => {
    await resetData("front-page-only");
    await useModel(request, modelUrl);
  });
  test.afterEach(async ({ request }) => {
    await useModel(request);
  });

  test("finds the set, compares what is ticked, and leads to each line, on a phone", async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({ width: 390, height: 844 });
    await signInWithRecipes(page);
    await page.goto("/curator", { timeout: FIRST_VISIT });
    const job = page.getByRole("link", { name: /^Compare recipes/ });
    await expectHydrated(job);
    await job.click();
    await expect(page).toHaveURL(/\?job=compare$/);
    await page
      .getByLabel("What are you after?")
      .fill("all the millionaire shortbread recipes we have");
    await page.getByRole("button", { name: "Ask", exact: true }).click();

    /* The set, before anything is compared: why each is there. */
    const found = page.getByTestId("compare-found");
    await expect(found).toBeVisible({ timeout: RUN });
    await expect(found).toContainText("I found 6, and 1 that might be.");
    const tick = (name: string) =>
      found.getByRole("checkbox", { name, exact: true });
    await expect(tick("Caramel Slice")).toBeChecked();
    await expect(found).toContainText(
      "“Caramel slice” is another name for it.",
    );
    await expect(tick("Lemon Shortbread Cookies")).not.toBeChecked();
    await expect(found).toContainText("But: It has no caramel layer.");
    await expectAccessible(page);
    await page.getByRole("button", { name: "Compare these 6" }).click();

    /* The comparison. */
    const result = page.getByTestId("compare-result");
    await expect(result).toBeVisible({ timeout: RUN });
    await expect(result.getByTestId("compare-odd")).toContainText(
      "Salted Caramel Millionaire Bars",
    );
    await expect(result.getByTestId("compare-odd")).toContainText(
      "no sweetened condensed milk",
    );
    await expect(result.getByTestId("compare-recipe")).toHaveCount(5);
    await expect(result.getByTestId("compare-claim").first()).toBeVisible();
    /* Nothing scrolls sideways. */
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await expectAccessible(page);

    /* A difference leads to the line it comes from. */
    const claim = result
      .getByTestId("compare-claim")
      .filter({ hasText: "Rice flour keeps it sandy." });
    await claim.getByRole("link").click();
    await expect(page).toHaveURL(
      /\/recipe\/brown-butter-millionaires-shortbread#ingredient-\d+$/,
    );
    const line = page.locator("li[data-linked]");
    await expect(line).toContainText("rice flour");
    await expect(line).toBeInViewport();

    /* Nothing was written but the recipes this test saved. */
    await page.goBack();
    await expect(result).toBeVisible({ timeout: RUN });
    await expect(page.getByTestId("curator-review")).toHaveCount(0);

    /* Its set again, to change. */
    await result.getByRole("link", { name: "Change the set" }).click();
    await expect(page).toHaveURL(/job=compare&r=/);
    await expect(
      page.getByRole("checkbox", { name: "Caramel Slice", exact: true }),
    ).toBeChecked();
  });

  test("takes recipes picked in search and on the side-by-side page", async ({
    page,
  }) => {
    test.slow();
    await signInWithRecipes(page);
    await page.goto("/compare?r=caramel-slice,caramel-shortbread-bars", {
      timeout: FIRST_VISIT,
    });
    await page.getByRole("link", { name: "Explain the differences" }).click();
    await expect(page).toHaveURL(
      /\/curator\?job=compare&r=caramel-slice,caramel-shortbread-bars$/,
    );
    const button = page.getByRole("button", { name: "Compare these 2" });
    await expect(button).toBeEnabled();

    await page.goto("/search?q=shortbread");
    const select = page.getByRole("button", { name: "Select", exact: true });
    await expectHydrated(select);
    await select.click();
    const bar = page.getByTestId("search-select-bar");
    await bar.getByRole("button", { name: "Select all shown" }).click();
    await bar.getByRole("link", { name: "Compare" }).click();
    await expect(page).toHaveURL(/\/curator\?job=compare&r=/);
    await expect(
      page.getByRole("checkbox", { name: "Easy Millionaire Shortbread" }),
    ).toBeChecked();
  });
});
