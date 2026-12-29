import { mkdir, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import { resolve } from "node:path";
import type { APIRequestContext } from "@playwright/test";
import { test, expect, type Page } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { workerDir } from "../support/workers";

/*
 * 62i: "Continue with Claude" when a local curator run stops on a full
 * GPU. The card is a full one written under the server's `RECIPE_DRM_DIR`
 * (`test-jobs/drm`, 62b's seam; the suite's is a missing directory, so no
 * other spec is checked), and the stand-in Ollama lists nothing loaded and
 * qwen3:8b at 5.2 GB on disk, so 62b's fit check refuses the run's first
 * load: the run ends "Stopped: GPU full — …" with the button. Clicking it
 * starts the same ask on Claude — the same stand-in answering the Messages
 * API (`/settings/test-llm?…&claude=1`, never the real API) — as a
 * follow-up of the stopped run. The stand-in's `/api/chat` is never asked.
 */
let model: Server;
let modelUrl: string;
/** Every `/api/chat` the stand-in was asked (none: the GPU is full). */
const chats: string[] = [];
/** Every Messages API body the stand-in Claude was sent. */
const claude: { messages: { content: { type: string; text?: string }[] }[] }[] =
  [];

const ASK = "a warming soup for tonight";
const ANSWER = "Try a red lentil soup tonight: it's ready in 30 minutes.";
/* This worker's server reads it (66t2, `support/workers.ts`). */
const DRM = resolve(workerDir("jobs"), "drm");
/** The workstation's card (40a), 5.8 GB held by another program. */
const TOTAL = 8_573_157_376;
const USED = 5_800_000_000;

test.beforeAll(async () => {
  model = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const json = (value: unknown, status = 200) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(value));
      };
      const where = new URL(request.url ?? "/", "http://stand-in").pathname;
      if (where === "/api/ps") return json({ models: [] });
      if (where === "/api/tags") {
        return json({ models: [{ name: "qwen3:8b", size: 5_200_000_000 }] });
      }
      if (where === "/api/chat") {
        chats.push(Buffer.concat(chunks).toString());
        return json({ error: "the GPU is full: never asked" }, 500);
      }
      if (where === "/v1/messages") {
        claude.push(JSON.parse(Buffer.concat(chunks).toString()));
        return json({
          id: `msg_${claude.length}`,
          type: "message",
          role: "assistant",
          model: "claude-sonnet-5",
          content: [{ type: "text", text: ANSWER }],
          stop_reason: "end_turn",
          usage: { input_tokens: 900, output_tokens: 30 },
        });
      }
      return json({}, 404);
    });
  });
  await new Promise<void>((done) => model.listen(0, "127.0.0.1", () => done()));
  modelUrl = `http://127.0.0.1:${(model.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  model.closeAllConnections();
  await new Promise<void>((done) => model.close(() => done()));
});

/** amdgpu's counters, full, where the server reads them. */
async function fullCard() {
  await mkdir(resolve(DRM, "card0", "device"), { recursive: true });
  await writeFile(
    resolve(DRM, "card0", "device", "mem_info_vram_used"),
    `${USED}\n`,
  );
  await writeFile(
    resolve(DRM, "card0", "device", "mem_info_vram_total"),
    `${TOTAL}\n`,
  );
}

async function useModels(request: APIRequestContext, on: boolean) {
  const response = await request.get(
    on
      ? `/settings/test-llm?url=${encodeURIComponent(modelUrl)}&claude=1`
      : "/settings/test-llm",
  );
  expect(response.ok()).toBe(true);
}

test.afterEach(async ({ request, resetData }) => {
  await useModels(request, false);
  /* Who answers was saved: the next spec starts from nothing saved. */
  await resetData();
  await rm(DRM, { recursive: true, force: true });
});

/* A page's first visit in `next dev` compiles it first (well past 5 s). */
const FIRST_VISIT = 30_000;
const RUN = 30_000;

const askBox = (page: Page) =>
  page.getByLabel("What are you after?", { exact: true });
const status = (page: Page) => page.getByTestId("curator-status");

test("a local run the GPU had no room for goes on with Claude (62i)", async ({
  page,
  request,
  resetData,
}) => {
  /* resetData writes `users/`: without it the sign-in fails when this
   * spec is the first a fresh server runs. */
  await resetData();
  await fullCard();
  await useModels(request, true);
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
  /* Claude answers where it is set up; the local model once Settings says. */
  await page.goto("/settings/tools", { timeout: FIRST_VISIT });
  const models = page.getByTestId("curator-models");
  await expect(
    models.getByRole("radio", { name: /Claude Sonnet 5 through the API/ }),
  ).toBeChecked();
  const local = models.getByRole("radio", { name: /qwen3:8b on this machine/ });
  await expectHydrated(local);
  await local.check();
  await page
    .getByTestId("curator-model-setting")
    .getByRole("button", { name: "Save" })
    .click();
  await expect(page.getByTestId("curator-model-status")).toHaveText(
    "Saved: qwen3:8b answers the curator from now on.",
  );
  await page.goto("/curator?job=ask", { timeout: FIRST_VISIT });

  await expectHydrated(askBox(page));
  await askBox(page).fill(ASK);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  const which = page.getByTestId("curator-which");
  await expect(which.or(page.getByTestId("curator-run"))).toBeVisible({
    timeout: FIRST_VISIT,
  });
  if (await which.isVisible()) {
    await which.getByRole("button", { name: "Something else" }).click();
  }
  await expect(page).toHaveURL(/\/curator\?run=[0-9A-Z]{26}$/, {
    timeout: FIRST_VISIT,
  });
  const stopped = new URL(page.url()).searchParams.get("run") ?? "";

  /* Refused before it loaded: the message, and the way on. */
  await expect(status(page)).toHaveText(
    /^Stopped: GPU full — GPU has 2\.8 GB free \(another program holds ~5\.8 GB\), qwen3:8b needs ~6\.2 GB$/,
    { timeout: RUN },
  );
  const offer = page.getByTestId("curator-continue-claude");
  await expect(offer).toContainText(
    "Asks the same again on Claude Sonnet 5, picking up this conversation · stops at $1.00",
  );
  expect(chats).toEqual([]);
  expect(claude).toEqual([]);

  const button = offer.getByRole("button", { name: "Continue with Claude" });
  await expectHydrated(button);
  await button.click();

  /* A new run of the same conversation, on Claude. */
  await expect(page).not.toHaveURL(new RegExp(`run=${stopped}$`), {
    timeout: FIRST_VISIT,
  });
  await expect(status(page)).toHaveText("Finished", { timeout: RUN });
  await expect(page.getByTestId("curator-answer")).toContainText(ANSWER);
  await expect(page.getByTestId("curator-picked-up")).toHaveText(
    "Continued with Claude Sonnet 5: the GPU had no room for the local model.",
  );
  await expect(page.getByTestId("curator-continue-claude")).toHaveCount(0);
  /* Claude was sent the ask once; the local model was never asked. */
  expect(claude).toHaveLength(1);
  const texts = claude[0].messages.flatMap((message) =>
    message.content
      .filter((block) => block.type === "text")
      .map((block) => block.text),
  );
  expect(texts.filter((text) => text === ASK)).toHaveLength(1);
  expect(chats).toEqual([]);

  /* The stopped run, reopened, names the run that picked it up. */
  const pickedUp = new URL(page.url()).searchParams.get("run") ?? "";
  await page.goto(`/curator?run=${stopped}`);
  await expect(page.getByTestId("curator-no-continue")).toHaveText(
    `Continued with Claude in run ${pickedUp}.`,
    { timeout: RUN },
  );
});
