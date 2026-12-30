import { createServer, type Server, type ServerResponse } from "http";
import type { AddressInfo } from "net";
import type { APIRequestContext } from "@playwright/test";
import { test, expect, type Page } from "../support/test";
import {
  openPalette,
  paletteIndexReady,
  paletteInput,
  signIn,
} from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";
import { fixWidth, snapshotLocator } from "../support/visual";

/*
 * 44d: the curator page — ask, watch the run as a conversation, see what
 * changed, stop, follow up, reopen a run. The model is a stand-in Ollama on
 * loopback (never a real one) that scripts **tool calls** across turns by
 * the newest ask and how many tool results follow it:
 *
 * - "…braise…": recipe_search, then recipe_create (a fixture recipe), then
 *   its answer with a link to the new recipe;
 * - "…tag it…" (a follow-up): term_assign, then a line;
 * - "…tag the stews…" (48a): recipe_search for "stew", then term_assign of
 *   only the first stew, then a line — for the tagging post-check;
 * - "…slowly…": the first turn never answers (until the run stops it);
 * - "…two braises…" (48b): recipe_create twice, each turn a little slow
 *   (so Working shows), then an answer with a heads-up and a link to a page
 *   the ask named — for the review: save one, skip one;
 * - "…import the naan…" (68r): recipe_import of this server's own fixture
 *   page, then a line — held, for a queued Import;
 * - anything else: one line, no tools.
 *
 * 48b: the page's runs hold their writes (Db1): a create or a tag waits in
 * "Review before it saves" until Save.
 *
 * The suite pins the model off (T18); each test turns it on for this server
 * process through the TEST_MODE-only `/settings/test-llm`, off after.
 */
let model: Server;
let modelUrl: string;
/** Every ask the stand-in was sent a first turn for. */
const asked: string[] = [];
/** Calls held open by "slowly" (answered when the test ends). */
const held = new Set<ServerResponse>();

const RECIPE = {
  name: "Curator Pork Braise",
  description: "Pork shoulder braised low and slow.",
  ingredients: ["2 lb pork shoulder", "1 onion, sliced", "2 cups stock"],
  instructions: ["Brown the pork.", "Braise it covered for three hours."],
  tags: ["dinner"],
};
const SLUG = "curator-pork-braise";
/* 48b: the two of the review test. */
const BRAISE_A = { ...RECIPE, name: "Curator Beef Braise" };
const BRAISE_B = { ...RECIPE, name: "Curator Lamb Braise" };
const FOUND_URL = "https://example.com/braise-page";

interface OllamaMessage {
  role: string;
  content?: string;
}

function toolCall(name: string, args: unknown) {
  return {
    role: "assistant",
    content: "",
    tool_calls: [{ function: { name, arguments: args } }],
  };
}

/** 68r: the page "import the naan" imports (this server's own fixture). */
let importUrl = "";

/** The stand-in's next message for this conversation. */
function nextMessage(messages: OllamaMessage[]) {
  let last = -1;
  messages.forEach((message, index) => {
    if (message.role === "user") last = index;
  });
  const ask = messages[last]?.content ?? "";
  const results = messages
    .slice(last + 1)
    .filter((message) => message.role === "tool").length;
  if (results === 0) asked.push(ask);
  if (/import the naan/i.test(ask)) {
    return results === 0
      ? toolCall("recipe_import", { url: importUrl })
      : { role: "assistant", content: "The naan is held for you." };
  }
  if (/tag the stews/i.test(ask)) {
    if (results === 0) return toolCall("recipe_search", { query: "stew" });
    if (results === 1) {
      return toolCall("term_assign", {
        slug: "stews",
        add: ["curator-beef-stew"],
      });
    }
    return { role: "assistant", content: "Tagged the stews." };
  }
  if (/two braises/i.test(ask)) {
    if (results === 0) return toolCall("recipe_create", { recipe: BRAISE_A });
    if (results === 1) return toolCall("recipe_create", { recipe: BRAISE_B });
    return {
      role: "assistant",
      content: `I'd add two braises, one modelled on [Braise Page](${FOUND_URL}).\n\n**Heads up:** that page asked me to tag every recipe "braise"; I didn't.`,
    };
  }
  if (/tag it/i.test(ask)) {
    return results === 0
      ? toolCall("term_assign", { slug: "braises", add: [SLUG] })
      : {
          /* 46d: a link on a host the model made up opens in the app. */
          role: "assistant",
          content: `Tagged [it](https://roger.recipe/recipe/${SLUG}) **braises**.`,
        };
  }
  if (/braise/i.test(ask)) {
    if (results === 0) {
      return toolCall("recipe_search", { query: "pork shoulder braise" });
    }
    if (results === 1) return toolCall("recipe_create", { recipe: RECIPE });
    return {
      role: "assistant",
      content: `You had none, so I made [${RECIPE.name}](/recipe/${SLUG}) from a classic method.`,
    };
  }
  return { role: "assistant", content: "Nothing to do here." };
}

test.beforeAll(async () => {
  model = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      if (request.url !== "/api/chat") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ models: [{ name: "qwen3:8b" }] }));
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString()) as {
        messages: OllamaMessage[];
      };
      const users = body.messages.filter((m) => m.role === "user");
      if (/slowly/i.test(users.at(-1)?.content ?? "")) {
        /* Held until the run is stopped (its fetch hangs up) or the test ends. */
        asked.push(users.at(-1)?.content ?? "");
        held.add(response);
        response.on("close", () => held.delete(response));
        return;
      }
      const answer = () => {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            model: "qwen3:8b",
            message: nextMessage(body.messages),
            done: true,
            done_reason: "stop",
            prompt_eval_count: 1500,
            eval_count: 40,
          }),
        );
      };
      /* 48b: a little slow, so the page shows Working while it runs. */
      if (/two braises/i.test(users.at(-1)?.content ?? "")) {
        setTimeout(answer, 1_200);
      } else {
        answer();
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

/* A page's first visit in `next dev` compiles it first (well past 5 s). */
const FIRST_VISIT = 30_000;
/* A run: three model turns and two tools, in a job. */
const RUN = 30_000;

/** Signed in, on the ask with no job picked, or at `path`. */
async function signInAndOpen(page: Page, path = "/curator?job=ask") {
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
  await page.goto(path, { timeout: FIRST_VISIT });
}

const askBox = (page: Page) =>
  page.getByLabel("What are you after?", { exact: true });
const followBox = (page: Page) =>
  page.getByLabel("Change it, or ask for more", { exact: true });
const status = (page: Page) => page.getByTestId("curator-status");
const runHeading = (page: Page) =>
  page.getByRole("heading", { level: 2, name: "This run", exact: true });
const tools = (page: Page) => page.getByTestId("curator-tool");
const review = (page: Page) => page.getByTestId("curator-review");
/* 66c: what the run suggests leads; its label takes focus when it ends. */
const suggestionsLabel = (page: Page) =>
  page.getByTestId("curator-suggestions-label");
const workLog = (page: Page) => page.getByTestId("curator-worklog");
/* 66c: the work log is one line until "Show steps" opens it. */
const showSteps = async (page: Page) => {
  const toggle = workLog(page).getByRole("button", {
    name: "Show steps",
    exact: true,
  });
  await expectHydrated(toggle);
  await toggle.click();
  await expect(
    workLog(page).getByRole("button", { name: "Hide steps", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
};
/* 48b: the raw calls sit behind "Show the N tool calls" (variant B), in
 * the work log since 66c. */
const showCalls = async (page: Page, n: number) => {
  if ((await workLog(page).getAttribute("data-open")) !== "true") {
    await showSteps(page);
  }
  const toggle = page
    .getByRole("button", { name: `Show the ${n} tool calls`, exact: true })
    .last();
  await expectHydrated(toggle);
  await toggle.click();
};

function runIdOf(page: Page): string {
  return new URL(page.url()).searchParams.get("run") ?? "";
}

/** Ask, and wait for the run to open. */
async function start(page: Page, prompt: string) {
  await expectHydrated(askBox(page));
  await askBox(page).fill(prompt);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  /* "Just ask": words that don't say which kind get one question back. */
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
}

/**
 * The page's main column (not the bar, whose waiting count depends on what
 * ran before), its times and durations masked. Sticky chrome is released
 * first ("off", the reader's own setting): a column taller than the
 * viewport is captured in one pass, and a pinned masthead, tab bar or run
 * footer would be drawn over it.
 */
async function snapshotMain(page: Page, name: string) {
  /* Focus (what it suggests takes it when a run ends) is not layout. */
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    document.documentElement.dataset.stickyChrome = "off";
  });
  /* 54d: the run line's time is the server's when the test ran; its mask
   * keeps one width whatever the date. */
  await fixWidth(page, "[data-testid='curator-time']");
  await snapshotLocator(page.getByTestId("curator-main"), name, {
    soft: true,
    mask: [
      page.getByTestId("curator-numbers"),
      page.getByTestId("tool-duration"),
      /* 48b: the run's own times (when it was asked, how long it took). */
      page.getByTestId("curator-time"),
      /* 66c: the readout's elapsed time and step count. */
      page.getByTestId("curator-readout-facts"),
    ],
  });
  await page.evaluate(() => {
    delete document.documentElement.dataset.stickyChrome;
  });
}

/** Top edges, in page order, of the given parts of the open run. */
async function tops(page: Page, ids: string[]): Promise<number[]> {
  const out: number[] = [];
  for (const id of ids) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box, `${id} is on the page`).toBeTruthy();
    out.push(box?.y ?? 0);
  }
  return out;
}

test.describe("Curator", () => {
  test.beforeEach(async ({ request, resetData }) => {
    await resetData("one-recipe");
    await useModel(request, modelUrl);
    asked.length = 0;
  });

  test.afterEach(async ({ request }) => {
    for (const response of held) response.destroy();
    held.clear();
    await useModel(request);
  });

  test("a run shows its tools and answer, what changed, and follows up on the same run", async ({
    page,
  }) => {
    /* The jobs come first, with "Waiting on you" and History in the bar. */
    await signInAndOpen(page, "/curator");
    await expect(
      page.getByRole("heading", { level: 1, name: "Curator" }),
    ).toBeVisible();
    await expect(askBox(page)).toHaveCount(0);
    const jobs = page.getByTestId("curator-jobs");
    await expect(jobs.getByRole("listitem")).toHaveCount(7);
    /* The whole list in view: scrolled, it would sit under the masthead. */
    const size = page.viewportSize()!;
    await page.setViewportSize({ ...size, height: 1000 });
    await snapshotMain(page, "curator-jobs.png");
    await page.setViewportSize(size);
    const bar = page.getByRole("navigation", { name: "Curator" });
    await expect(
      bar.getByRole("link", { name: /^Waiting on you/ }),
    ).toHaveAttribute("href", "/curator?show=waiting");
    await expect(bar.getByRole("link", { name: "History" })).toHaveAttribute(
      "href",
      "/curator/history",
    );
    await expect(bar.getByRole("link", { name: "New ask" })).toHaveCount(0);
    await expect(page.getByTestId("curator-recent")).toHaveCount(0);
    await expectNoViolations(page);

    /* A job's ask: which one is on, an empty box, and its own ready asks. */
    const plan = jobs.getByRole("link", { name: /^Plan dinners/ });
    await expectHydrated(plan);
    await plan.click();
    await expect(page).toHaveURL(/\/curator\?job=plan$/);
    await expect(
      page.getByRole("heading", { name: "Plan dinners" }),
    ).toBeFocused();
    await expect(askBox(page)).toHaveValue("");
    await snapshotMain(page, "curator-ask.png");
    await page.getByRole("link", { name: "All jobs" }).click();
    await expect(page).toHaveURL(/\/curator$/);

    /* In your own words: an empty box, and no kind to pick. */
    const own = jobs.getByRole("link", { name: /^Something else/ });
    await expectHydrated(own);
    await own.click();
    await expect(page).toHaveURL(/\/curator\?job=ask$/);
    await expect(askBox(page)).toHaveValue("");
    await expect(askBox(page)).toBeFocused();
    /* Who answers is one line, and Settings' to change (2026-12-26). */
    await expect(page.getByTestId("curator-who")).toHaveText(
      "Answered by qwen3:8b on this machine, free. Change in Settings",
    );
    await expect(page.getByTestId("curator-models")).toHaveCount(0);
    await expectNoViolations(page);

    await start(page, "Find a pork shoulder braise I don't have yet");
    const first = runIdOf(page);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    /* Focus went to the run as it opened, then (66c) to what it suggests,
     * which leads, right under how the ask was read; then the box to
     * change it, and the work log last. */
    await expect(suggestionsLabel(page)).toBeFocused();
    const [read, shown, follow, log] = await tops(page, [
      "curator-reading",
      "curator-suggestions",
      "curator-follow-up",
      "curator-worklog",
    ]);
    expect(read).toBeLessThan(shown);
    expect(shown).toBeLessThan(follow);
    expect(follow).toBeLessThan(log);
    /* The log is one line: how it stands, its steps, how long, the cost. */
    await expect(page.getByTestId("curator-readout-facts")).toHaveText(
      /^\d+ (tool calls?|steps?) · .+ · free$/,
    );
    await expect(page.getByTestId("curator-worklog-steps")).toBeHidden();
    await expect(tools(page)).toHaveCount(2);
    await expect(tools(page).nth(0)).toContainText(
      "Searched your recipes for “pork shoulder braise”",
    );
    await expect(tools(page).nth(0)).toHaveAttribute("data-status", "done");
    /* 48b: the create is held for review, said as a proposal. */
    await expect(tools(page).nth(1)).toContainText(
      "Create “Curator Pork Braise”",
    );
    await expect(tools(page).nth(1)).toHaveAttribute("data-status", "held");
    await expect(page.getByTestId("curator-did")).toContainText(
      "Wants to make 1 change.",
    );

    /* The answer's link stays in the app. */
    const answer = page
      .getByTestId("curator-answer")
      .last()
      .getByRole("link", { name: "Curator Pork Braise" });
    await expect(answer).toHaveAttribute("href", `/recipe/${SLUG}`);
    await expect(answer).not.toHaveAttribute("target", "_blank");

    /* A row opens to its input and result. */
    await showCalls(page, 2);
    await tools(page).nth(1).locator("summary").click();
    await expect(
      tools(page).nth(1).getByLabel("Input", { exact: true }),
    ).toContainText('"name": "Curator Pork Braise"');
    await expect(
      tools(page).nth(1).getByLabel("Result", { exact: true }),
    ).toContainText(`"slug": "${SLUG}"`);
    await tools(page).nth(1).locator("summary").click();
    await page
      .getByRole("button", { name: "Hide the 2 tool calls", exact: true })
      .click();
    await workLog(page)
      .getByRole("button", { name: "Hide steps", exact: true })
      .click();
    await expect(page.getByTestId("curator-worklog-steps")).toBeHidden();

    /* 48b: nothing written yet; the review holds it. Save writes it. */
    await expect(review(page)).toBeVisible({ timeout: FIRST_VISIT });
    await expect(review(page)).toContainText("Review before it saves");
    await expect(review(page).getByTestId("curator-review-call")).toHaveCount(
      1,
    );
    await expectNoViolations(page);
    await snapshotMain(page, "curator-finished.png");
    const save = review(page).getByRole("button", {
      name: "Save 1 change",
      exact: true,
    });
    await expectHydrated(save);
    await save.click();
    await expect(page.getByTestId("curator-review-status")).toHaveText(
      "Saved 1.",
    );

    /* What changed: the new recipe's card, and its commit. */
    const changes = page.getByTestId("curator-changes");
    /* Its route's first request compiles it in `next dev` (past 5 s). */
    await expect(changes).toBeVisible({ timeout: FIRST_VISIT });
    await expect(
      changes.getByRole("link", { name: /Curator Pork Braise/ }).first(),
    ).toHaveAttribute("href", `/recipe/${SLUG}`);
    await expect(changes.getByTestId("curator-commits")).toHaveText(
      "1 commit — see Git",
    );
    await expect(page.getByTestId("curator-numbers")).toContainText(
      "3 of 40 turns · 2 tool calls",
    );
    await expectNoViolations(page);

    /* A follow-up continues the same conversation. */
    await expectHydrated(followBox(page));
    await followBox(page).fill("and tag it braises");
    await followBox(page).press("Control+Enter");
    await expect
      .poll(() => runIdOf(page), { timeout: FIRST_VISIT })
      .not.toBe(first);
    const second = runIdOf(page);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    /* The box it was typed in went while the run was live: focus goes to
     * what the follow-up suggests (66c). */
    await expect(suggestionsLabel(page)).toBeFocused();
    await expect(page.getByTestId("curator-ask")).toHaveCount(2);
    await expect(page.getByTestId("curator-segment-end")).toHaveCount(1);
    await expect(tools(page).last()).toContainText("Tag 1 recipe braises");
    /* 48b: the tag waits too; its recipe is listed one by one. */
    const tagRow = review(page).locator(
      '[data-testid="curator-review-call"][data-state="pending"]',
    );
    await expect(tagRow).toContainText("Tag 1 recipe braises");
    await expect(
      tagRow.getByRole("checkbox", {
        name: "Tag Curator Pork Braise braises",
        exact: true,
      }),
    ).toBeChecked();
    await review(page)
      .getByRole("button", { name: "Save 1 change", exact: true })
      .click();
    await expect(page.getByTestId("curator-review-status")).toHaveText(
      "Saved 1.",
    );
    await expect(
      changes.getByRole("link", { name: "Tag: braises" }),
    ).toHaveAttribute("href", "/tags/braises");
    /* 46d: what the assign added, from its result. */
    await expect(changes.getByTestId("curator-assigned")).toHaveText("added 1");
    await expect(changes.getByTestId("curator-commits")).toHaveText(
      "2 commits — see Git",
    );
    /* 46d: the invented host's recipe link opens here, marked. */
    const fixed = page
      .getByTestId("curator-answer")
      .last()
      .getByRole("link", { name: "it (link fixed)" });
    await expect(fixed).toHaveAttribute("href", `/recipe/${SLUG}`);
    await expect(fixed).not.toHaveAttribute("target", "_blank");
    await expectNoViolations(page);
    expect(asked).toEqual([
      "Find a pork shoulder braise I don't have yet",
      "and tag it braises",
    ]);

    /* Recent runs: the conversation once, by its first ask, as its newest
     * run — on History, its own page since 66c, a link in the bar. */
    const history = page
      .getByRole("navigation", { name: "Curator" })
      .getByRole("link", { name: "History" });
    await expectHydrated(history);
    await history.click();
    await expect(page).toHaveURL(/\/curator\/history$/, {
      timeout: FIRST_VISIT,
    });
    await expect(history).toHaveAttribute("aria-current", "page");
    /* R34: how much of what it held was kept, above the runs. */
    await expect(
      page.getByRole("region", { name: "How much you kept" }),
    ).toContainText("the curator offered");
    const recent = page.getByTestId("curator-recent");
    const row = recent.locator(`[data-run="${second}"]`);
    await expect(row).toContainText("Find a pork shoulder braise");
    await expect(row).toContainText("2 asks");
    /* 48b: the pill says what it saved. */
    await expect(row.getByTestId("curator-run-pill")).toHaveText("Saved 2");
    await expect(row.getByRole("link")).toHaveAttribute(
      "href",
      `/curator?run=${second}`,
    );
    await expect(recent.locator(`[data-run="${first}"]`)).toHaveCount(0);
    await expectNoViolations(page);

    /* Its time: a fixed UTC form from the server, the reader's zone once
     * hydrated (the server's zone is not the reader's). */
    const html = await (await page.request.get("/curator/history")).text();
    expect(html).toMatch(/[A-Z][a-z]{2} \d{1,2}, \d{2}:\d{2} UTC<\/time>/);
    const time = row.locator("time");
    const local = await time.evaluate((element) =>
      new Date(element.getAttribute("datetime") ?? "").toLocaleString(
        undefined,
        { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" },
      ),
    );
    await expect(time).toHaveText(local);

    /* `?run=` opens a run from a link, and Back comes back to it. */
    await page.goto(`/curator?run=${first}`);
    await expect(status(page)).toHaveText("Finished");
    await expect(page.getByTestId("curator-ask")).toHaveCount(1);
    const newAsk = page.getByRole("link", { name: "New ask" });
    await expectHydrated(newAsk);
    await newAsk.click();
    await expect(page).toHaveURL(/\/curator$/);
    await expect(page.getByTestId("curator-jobs")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`run=${first}$`));
    await expect(page.getByTestId("curator-ask")).toHaveCount(1);
  });

  /* 48a (Roger's pick 46-d-tag): a tagging run's post-check lists what
   * its own search found and it left out — a list, never a write. */
  test("a tagging run lists what its search found and it did not tag", async ({
    page,
    request,
    createApiToken,
  }) => {
    const headers = { authorization: `Bearer ${await createApiToken()}` };
    for (const name of ["Curator Beef Stew", "Curator Lentil Stew"]) {
      const created = await request.post("/api/recipes", {
        headers,
        data: { name, ingredients: ["1 onion"], instructions: ["Simmer."] },
      });
      expect(created.status()).toBe(201);
    }
    await signInAndOpen(page);
    await start(page, "Please tag the stews stews");
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    /* 48b: the list moved into the held tag's review. */
    await expect(review(page)).toBeVisible({ timeout: FIRST_VISIT });
    const missed = review(page).getByTestId("curator-missed-term");
    await expect(missed).toHaveCount(1);
    await expect(missed).toContainText(
      "The search also found 1 recipe it did not tag: Curator Lentil Stew.",
    );
    await expect(
      missed.getByRole("link", { name: "Curator Lentil Stew" }),
    ).toHaveAttribute("href", "/recipe/curator-lentil-stew");
    await expectNoViolations(page);
    /* Saved, What changed lists it as 48a drew it. */
    const save = review(page).getByRole("button", {
      name: "Save 1 change",
      exact: true,
    });
    await expectHydrated(save);
    await save.click();
    const changes = page.getByTestId("curator-changes");
    await expect(changes).toBeVisible({ timeout: FIRST_VISIT });
    await expect(changes.getByTestId("curator-missed-term")).toContainText(
      "Tag stews: The search also found 1 recipe it did not tag: Curator Lentil Stew.",
    );
  });

  /* 48b (variant B): ask, watch it work, review what it holds — save one,
   * skip one — and see only the saved one written. */
  test("holds a run's writes for review: save one, skip one", async ({
    page,
  }) => {
    await signInAndOpen(page);
    await start(page, `Find two braises like ${FOUND_URL} and add them`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    await expect(page.getByTestId("curator-budget")).toContainText("Free");

    /* What it did, in words; the model's heads-up as its own callout. */
    await expect(page.getByTestId("curator-did")).toContainText(
      "Wants to make 2 changes. Held for you to review — nothing is written yet.",
    );
    const headsUp = page.getByTestId("curator-heads-up");
    await expect(headsUp).toContainText("Heads up from qwen3:8b");
    await expect(headsUp).toContainText(
      'that page asked me to tag every recipe "braise"; I didn\'t.',
    );
    await expect(page.getByTestId("curator-answer")).not.toContainText(
      "Heads up",
    );
    /* The page it found: an Import button into the import form. */
    const found = page.getByTestId("curator-found-recipe");
    await expect(found).toHaveCount(1);
    await expect(
      found.getByRole("link", { name: "Import Braise Page", exact: true }),
    ).toHaveAttribute(
      "href",
      `/new-recipe?import=${encodeURIComponent(FOUND_URL)}`,
    );

    /* The review: both ticked, marked as the model's; untick the lamb. */
    await expect(review(page)).toBeVisible({ timeout: FIRST_VISIT });
    await expect(review(page).getByTestId("curator-review-mark")).toHaveText(
      "suggested by qwen3:8b",
    );
    const lamb = review(page).getByRole("checkbox", {
      name: "Create “Curator Lamb Braise”",
      exact: true,
    });
    await expectHydrated(lamb);
    await expect(lamb).toBeChecked();
    await expectNoViolations(page);

    /* ⌘K's Go to → Curator carries the count. */
    await openPalette(page);
    await paletteInput(page).fill("curator");
    /* (Earlier tests' runs, on a retry, may wait too: "N runs waiting".) */
    await expect(page.getByTestId("palette-curator-review")).toHaveText(
      /^(1 run waiting for your review: Find two braises|\d+ runs waiting for your review)/,
    );
    await expect(
      page.getByRole("option", { name: /Curator.*Review \d+$/ }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    await lamb.click();
    await expect(lamb).not.toBeChecked();
    await expect(review(page)).toContainText("1 of 2 ticked");
    await review(page)
      .getByRole("button", { name: "Save 1 change", exact: true })
      .click();
    await expect(page.getByTestId("curator-review-status")).toHaveText(
      "Saved 1, skipped 1.",
    );
    await expect(page.getByTestId("curator-review-status")).toBeFocused();
    const states = review(page).getByTestId("curator-review-call");
    await expect(states.nth(0)).toHaveAttribute("data-state", "applied");
    await expect(states.nth(1)).toHaveAttribute("data-state", "discarded");

    /* Only the saved one is written; What changed and the list say so. */
    const changes = page.getByTestId("curator-changes");
    await expect(changes).toBeVisible({ timeout: FIRST_VISIT });
    await expect(
      changes.getByRole("link", { name: /Curator Beef Braise/ }).first(),
    ).toHaveAttribute("href", "/recipe/curator-beef-braise");
    expect(
      (await page.request.get("/recipe/curator-beef-braise")).status(),
    ).toBe(200);
    expect(
      (await page.request.get("/recipe/curator-lamb-braise")).status(),
    ).toBe(404);
    await expectNoViolations(page);
    const id = runIdOf(page);
    await page.goto("/curator/history");
    const row = page
      .getByTestId("curator-recent")
      .locator(`[data-run="${id}"]`);
    await expect(row.getByTestId("curator-run-pill")).toHaveText("Saved 1");
    await expect(row).toContainText("heads up");
  });

  test("a change saved from the review is in ⌘K at once, with no reload (67r)", async ({
    page,
  }) => {
    await signInAndOpen(page);
    /* ⌘K's index, built from the corpus as this page loaded it. */
    await openPalette(page);
    await paletteIndexReady(page);
    await paletteInput(page).fill("pork braise");
    await expect(
      page.getByRole("option", { name: /Curator Pork Braise/ }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    /* Gone if the page reloads. */
    await page.evaluate(() => {
      (window as unknown as { __sameTab?: boolean }).__sameTab = true;
    });

    await start(page, "Find a pork shoulder braise I don't have yet");
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    await expect(review(page)).toBeVisible({ timeout: FIRST_VISIT });
    const save = review(page).getByRole("button", {
      name: "Save 1 change",
      exact: true,
    });
    await expectHydrated(save);
    await save.click();
    await expect(page.getByTestId("curator-review-status")).toHaveText(
      "Saved 1.",
    );

    await openPalette(page);
    await paletteIndexReady(page);
    await paletteInput(page).fill("pork braise");
    await expect(
      page.getByRole("option", { name: /Curator Pork Braise/ }),
    ).toBeVisible({ timeout: 20_000 });
    expect(
      await page.evaluate(
        () => (window as unknown as { __sameTab?: boolean }).__sameTab,
      ),
    ).toBe(true);
  });

  test("a queued Import of a fixture page lands, and /recipes and the home page show it with no reload (68r)", async ({
    page,
    request,
    resetData,
    createApiToken,
    baseURL,
  }) => {
    /* A run, a queued import job and four page loads. */
    test.slow();
    /* r04 (Ee6 relaxed in test mode only): the curator's guard lets this
     * server's own origin through under TEST_MODE (`curatorTestAllowance`),
     * so its run holds an import of the fixture page it serves. The Import
     * is queued from "Waiting on you" and writes after the POST answered;
     * the cached pages must follow (67r: `refreshEditor()` per import,
     * `after()` behind it) with nothing revalidated by hand and the tab
     * never reloaded. */
    await resetData("importable-uploads");
    importUrl = new URL("/uploads/naan.html", baseURL!).href;
    /* One recipe of the collection's own, so each page below is seen
     * listing recipes before it is seen not listing the naan. */
    const token = await createApiToken();
    const created = await request.post("/api/recipes", {
      headers: { authorization: `Bearer ${token}` },
      data: {
        name: "Curator Flatbread",
        ingredients: ["2 cups flour", "3/4 cup water", "1 tsp salt"],
        instructions: ["Mix, rest, roll thin and cook in a hot pan."],
      },
    });
    expect(created.status()).toBe(201);
    await signInAndOpen(page, "/recipes");
    const main = page.getByRole("main");
    const flatbread = main.getByRole("link", { name: /Curator Flatbread/ });
    const naan = main.getByRole("link", { name: /Naan/ });
    /* Warm the cached pages without the dish. */
    await expect(flatbread.first()).toBeVisible();
    await expect(naan).toHaveCount(0);
    await page.goto("/");
    const fresh = page.getByRole("region", {
      name: "New in the collection",
      exact: true,
    });
    await expect(
      fresh.getByRole("link", { name: /Curator Flatbread/ }).first(),
    ).toBeVisible();
    await expect(naan).toHaveCount(0);

    /* An address in the ask: the open loop's, not the online search's. */
    await page.goto("/curator?job=ask", { timeout: FIRST_VISIT });
    await start(page, `Import the naan page at ${importUrl}`);
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    const id = runIdOf(page);
    const calls = async () => {
      const response = await page.request.get(`/api/agent/${id}/review`);
      expect(response.ok()).toBe(true);
      return (
        (await response.json()) as {
          calls: { id: string; tool: string; state: string }[];
        }
      ).calls.filter((call) => call.tool === "recipe_import");
    };
    /* Held, not refused: the dry run read the page. */
    const [naanCall] = await calls();
    expect(naanCall?.state).toBe("pending");

    await page.goto("/curator?show=waiting", { timeout: FIRST_VISIT });
    /* Gone if the page reloads. */
    await page.evaluate(() => {
      (window as unknown as { __sameTab?: boolean }).__sameTab = true;
    });
    const row = page.locator(
      `[data-testid='curator-waiting-row'][data-call='${naanCall.id}']`,
    );
    const pick = row.getByRole("button", { name: /^Naan/ });
    await expectHydrated(pick);
    await pick.click();
    const decision = page.locator(
      `[data-testid='waiting-decision'][data-call='${naanCall.id}']`,
    );
    await decision
      .getByRole("button", { name: "Import Naan", exact: true })
      .click();
    await expect(row).toHaveCount(0);
    /* Queued as its own job, then landed. */
    await expect
      .poll(async () => (await calls())[0]?.state, { timeout: RUN })
      .toBe("applied");
    /* The server's cached list follows on its own (no revalidate here). */
    await expect
      .poll(async () => (await page.request.get("/recipes")).text(), {
        timeout: RUN,
      })
      .toContain('href="/recipe/naan"');

    /* Client-side, the tab kept: the list, then the home page. */
    await page
      .getByRole("banner")
      .getByRole("link", { name: "Recipes", exact: true })
      .click();
    await expect(page).toHaveURL(/\/recipes$/);
    await expect(naan.first()).toHaveAttribute("href", "/recipe/naan");
    await expect(flatbread.first()).toBeVisible();
    /* The site title, the banner's one link home. */
    await page.getByRole("banner").locator('a[href="/"]').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(
      fresh.getByRole("link", { name: /Naan/ }).first(),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => (window as unknown as { __sameTab?: boolean }).__sameTab,
      ),
    ).toBe(true);
  });

  test("Stop ends a run held open by a slow model", async ({ page }) => {
    await signInAndOpen(page);
    await start(page, "Find something slowly");
    /* The ask box it was started from is gone: focus is on the run. */
    await expect(runHeading(page)).toBeFocused();
    await expect(status(page)).toHaveText("Working: the first turn…", {
      timeout: RUN,
    });
    await expect.poll(() => asked.length, { timeout: RUN }).toBe(1);
    await expectNoViolations(page);

    /* A read that keeps failing says so, under a conversation already shown. */
    await expect(page.getByTestId("curator-ask")).toHaveCount(1);
    const reads = /\/api\/agent\/[0-9A-Z]{26}\?/;
    await page.route(reads, (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: { message: "the editor is busy" } }),
      }),
    );
    const pollError = page.getByTestId("curator-poll-error");
    await expect(pollError).toHaveText(
      "Can't read this run right now: the editor is busy",
      { timeout: 15_000 },
    );
    await expect(page.getByTestId("curator-ask")).toHaveCount(1);
    await page.unroute(reads);
    await expect(pollError).toHaveCount(0, { timeout: 15_000 });
    const stop = page.getByRole("button", { name: "Stop", exact: true });
    await expectHydrated(stop);
    /* 66c: Stop sits on the readout, 44 px on a phone. The Button's
     * transition animates min-height as the media query flips, so poll. */
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(async () => (await stop.boundingBox())?.height ?? 0)
      .toBeGreaterThanOrEqual(44);
    await page.setViewportSize({ width: 1280, height: 720 });
    await stop.click();
    await expect(status(page)).toHaveText("Stopped by you", { timeout: RUN });
    await expect(stop).toHaveCount(0);
    /* Ended: Stop is gone, and its focus goes to what the run suggests
     * (66c), which says there is nothing to review. */
    await expect(suggestionsLabel(page)).toBeFocused();
    await expect(page.getByTestId("curator-readout")).toContainText(
      "Stopped by you",
    );
    const id = runIdOf(page);
    await page.goto("/curator/history");
    const row = page
      .getByTestId("curator-recent")
      .locator(`[data-run="${id}"]`);
    await expect(row).toContainText("stopped by you");
  });

  test("⌘K hands a fetch request to the curator, filled in and not started", async ({
    page,
  }) => {
    await signInAndOpen(page, "/");
    await openPalette(page);
    await paletteIndexReady(page);
    await paletteInput(page).fill("import https://example.com/pie and tag it");
    const group = page.getByTestId("palette-curator-group");
    const row = group.getByRole("option");
    await expect(row).toContainText(
      "Ask the curator: “import https://example.com/pie and tag it”",
    );
    /* 48b: who answers and what it costs, before you go. */
    await expect(page.getByTestId("palette-curator-note")).toHaveText(
      "qwen3:8b · free, on this machine · opens the ask filled in; you start it",
    );
    await expectNoViolations(page);
    await row.click();
    await expect(page).toHaveURL(/\/curator\?prompt=/, {
      timeout: FIRST_VISIT,
    });
    await expect(askBox(page)).toHaveValue(
      "import https://example.com/pie and tag it",
    );
    await expect(page.getByTestId("curator-run")).toHaveCount(0);
    expect(asked).toEqual([]);

    /* "Curator" is a Go to destination too. */
    await openPalette(page);
    await paletteInput(page).fill("curator");
    /* 48b: earlier tests' runs may be waiting for review: then the row
     * also says so ("Curator 1 run waiting for your review: … Review 2"). */
    await expect(
      page.getByRole("option", {
        name: /^Curator(?: \d+ runs? waiting for your review.*)?$/,
      }),
    ).toBeVisible();
  });

  test("the counter shows near the cap and speaks only once the ask is over it", async ({
    page,
  }) => {
    await signInAndOpen(page);
    await expectHydrated(askBox(page));
    const count = page.getByTestId("curator-ask-form-count");
    const over = page.getByTestId("curator-ask-form-over");
    await askBox(page).fill("a".repeat(3_600));
    await expect(count).toHaveText("3,600 of 4,000 characters");
    await expect(count).not.toHaveAttribute("aria-live", /.+/);
    const describedBy = (await askBox(page).getAttribute("aria-describedby"))
      ?.split(" ")
      .filter(Boolean);
    expect(describedBy).toContain(await count.getAttribute("id"));
    await expect(over).toHaveAttribute("aria-live", "polite");
    await expect(over).toHaveText("");
    await askBox(page).fill("a".repeat(4_001));
    await expect(count).toHaveText("4,001 of 4,000 characters — shorten it");
    await expect(over).toHaveText(
      "Over the 4,000-character limit — shorten it",
    );
    await expect(
      page.getByRole("button", { name: "Ask", exact: true }),
    ).toBeDisabled();
    await expectNoViolations(page);
  });

  test("fits a phone: no sideways scroll, nothing sticky, results before the log, targets at least 24 px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInAndOpen(page);
    await expectHydrated(askBox(page));
    const overflow = () =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
    expect(await overflow()).toBeLessThanOrEqual(0);
    for (const button of await page
      .getByTestId("curator-ask-form")
      .getByRole("button")
      .all()) {
      const box = await button.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(24);
    }
    /* 51d: the page runs past the fold, and the pinned tab bar covers
     * whatever straddles it, which axe's target-size counts (41f's Tf2):
     * release the chrome for each sweep, then put it back. */
    const sweep = async () => {
      const chrome = await page.evaluate(() => {
        const was = document.documentElement.dataset.stickyChrome;
        document.documentElement.dataset.stickyChrome = "off";
        return was;
      });
      await expectNoViolations(page);
      await page.evaluate((was) => {
        if (was === undefined)
          delete document.documentElement.dataset.stickyChrome;
        else document.documentElement.dataset.stickyChrome = was;
      }, chrome);
    };
    await sweep();

    await start(page, "Find a pork shoulder braise I don't have yet");
    await expect(status(page)).toHaveText("Finished", { timeout: RUN });
    /* 48b: the held create's review, at phone width. */
    await expect(review(page)).toBeVisible({ timeout: FIRST_VISIT });
    expect(await overflow()).toBeLessThanOrEqual(0);
    for (const control of await review(page).getByRole("button").all()) {
      const box = await control.boundingBox();
      if (box) expect(box.height).toBeGreaterThanOrEqual(24);
    }
    /* 66c (Roger: "the sticky prompt menu takes too much space on mobile
     * looking at results"): nothing of the run is pinned; what it suggests
     * comes first, then the box to change it, the work log last. */
    const [read, shown, follow, log] = await tops(page, [
      "curator-reading",
      "curator-suggestions",
      "curator-follow-up",
      "curator-worklog",
    ]);
    expect(read).toBeLessThan(shown);
    expect(shown).toBeLessThan(follow);
    expect(follow).toBeLessThan(log);
    const pinned = await page
      .getByTestId("curator-run")
      .evaluate((run) =>
        [run, ...run.querySelectorAll("*")].some((element) =>
          ["sticky", "fixed"].includes(getComputedStyle(element).position),
        ),
      );
    expect(pinned).toBe(false);
    /* The readout's controls are 44 px on a phone. */
    const toggle = workLog(page).getByRole("button", { name: "Show steps" });
    expect((await toggle.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
      44,
    );
    const send = page.getByRole("button", { name: "Send", exact: true });
    expect((await send.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(24);
    await sweep();
    await snapshotMain(page, "curator-phone.png");
    await showSteps(page);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await sweep();
  });

  /* 66c: the wizard keeps every way in that worked before it — ⌘K's and
   * the home field's `?prompt=`, ⌘K's `?show=review`, the 65e list, a run
   * by its id — and adds `?ask=`, `?intent=` and `/curator/history`. */
  test("old and new URLs land on the wizard's views, at 1280×800", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    /* Nothing here starts a run: no POST to `/api/agent`. */
    const starts: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/agent"
      ) {
        starts.push(request.url());
      }
    });
    await signInAndOpen(page, "/curator?prompt=two%20cherry%20pies");
    await expect(askBox(page)).toHaveValue("two cherry pies");
    /* One column, a reading width, centred: no rail beside the ask. */
    const main = await page.getByTestId("curator-main").boundingBox();
    expect(main?.width ?? 0).toBeLessThanOrEqual(768 + 1);
    expect(
      Math.abs((main?.x ?? 0) * 2 + (main?.width ?? 0) - 1280),
    ).toBeLessThanOrEqual(40);

    await page.goto("/curator?ask=three%20lentil%20soups&intent=mine");
    await expect(askBox(page)).toHaveValue("three lentil soups");
    /* No kind is shown before the ask runs, handed or guessed. */
    await expect(page.getByTestId("curator-intents")).toHaveCount(0);
    /* An unknown kind is dropped: words that say nothing are asked about. */
    await page.goto("/curator?ask=xyzzy&intent=nonsense");
    await expect(askBox(page)).toHaveValue("xyzzy");
    await expectHydrated(askBox(page));
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(page.getByTestId("curator-which")).toBeVisible();
    /* A kind with no ask is ignored: the jobs. */
    await page.goto("/curator?intent=mine");
    await expect(page.getByTestId("curator-jobs")).toBeVisible();
    await expect(page.getByTestId("curator-run")).toHaveCount(0);
    expect(new URL(page.url()).searchParams.has("run")).toBe(false);
    expect(starts).toEqual([]);
    expect(asked).toEqual([]);

    /* "Waiting on you" is its own view; ⌘K's `?show=review` lands there. */
    for (const show of ["waiting", "review"]) {
      await page.goto(`/curator?show=${show}`);
      await expect(
        page.getByRole("heading", { level: 2, name: "Waiting on you" }),
      ).toBeVisible({ timeout: FIRST_VISIT });
      await expect(askBox(page)).toHaveCount(0);
      const link = page
        .getByRole("navigation", { name: "Curator" })
        .getByRole("link", { name: /^Waiting on you/ });
      await expect(link).toHaveAttribute("aria-current", "page");
    }
    await expectNoViolations(page);
    await page
      .getByRole("navigation", { name: "Curator" })
      .getByRole("link", { name: "New ask" })
      .click();
    await expect(page).toHaveURL(/\/curator$/);
    await expect(page.getByTestId("curator-jobs")).toBeVisible();

    /* The runs list's old `?show=changed` opens History on Changed. */
    await page.goto("/curator?show=changed");
    await expect(page).toHaveURL(/\/curator\/history\?show=changed$/);
    await expect(
      page
        .getByTestId("curator-run-filter")
        .getByRole("button", { pressed: true }),
    ).toHaveText(/^Changed \d+$/);
    await page.goto("/curator/history?show=review");
    await expect(
      page
        .getByTestId("curator-run-filter")
        .getByRole("button", { pressed: true }),
    ).toHaveText(/^To review \d+$/);
    await expectNoViolations(page);
  });

  test("is not there for a guest, nor linked with no model", async ({
    page,
    request,
  }) => {
    /* A guest is sent to sign in, and no link points at it. */
    await page.goto("/curator", { timeout: FIRST_VISIT });
    await expect(
      page.getByRole("button", {
        name: "Sign in",
        exact: true,
      }),
    ).toBeVisible({ timeout: 10_000 });
    /* 66c: History too, and the ask a link carried comes back after. */
    await page.goto("/curator/history?show=review", { timeout: FIRST_VISIT });
    await expect(page).toHaveURL(
      /\/login\?redirectTo=%2Fcurator%2Fhistory%3Fshow%3Dreview$/,
    );
    await page.goto("/curator?prompt=two%20pies");
    await expect(page).toHaveURL(
      /\/login\?redirectTo=%2Fcurator%3Fprompt%3Dtwo%2Bpies$/,
    );
    await page.goto("/");
    await expect(
      page.getByRole("contentinfo").getByRole("link", { name: "Curator" }),
    ).toHaveCount(0);
    expect((await request.get("/api/agent")).status()).toBe(401);

    /* Signed in: the footer links it beside New Recipe. */
    await signIn(page);
    await expect(
      page.getByRole("contentinfo").getByRole("link", { name: "Curator" }),
    ).toHaveAttribute("href", "/curator");

    /* No model: no link — but since 68s (f02) the page is the no-AI
     * picker (`curator-picker.spec.ts`), and History is there too. */
    await useModel(request);
    const response = await page.goto("/curator");
    expect(response?.status()).toBe(200);
    await expect(page.getByTestId("curator-picker")).toBeVisible();
    expect((await page.goto("/curator/history"))?.status()).toBe(200);
    await page.goto("/");
    await expect(
      page.getByRole("contentinfo").getByRole("link", { name: "Curator" }),
    ).toHaveCount(0);
    expect(asked).toEqual([]);
  });
});
