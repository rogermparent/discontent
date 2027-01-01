// @vitest-environment node
//
// The curator cases' saved web (`scripts/savedWeb.ts`, `savedYtdlp.mjs`): what
// is saved and asked again, what stands in for a search in other words, what a
// miss says, and that none of it is the editor's.

import { execFile } from "node:child_process";
import {
  chmod,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  realPacing,
  setPacingTesting,
  SiteState,
} from "../websites/recipe-website/editor/controller/curation/sitePacing";
import { fetchPageStep } from "../websites/recipe-website/editor/controller/jobs/steps";
import { webSearch } from "../websites/recipe-website/editor/controller/agent/tools/webSearch";
import {
  SAVE_AGAIN_AFTER_MS,
  SAVE_SEARCH_GAP_MS,
  SavedWeb,
  closeSearch,
  notScored,
  webReport,
  type SavedSearch,
  type SavedWebOptions,
  type WebUse,
} from "../websites/recipe-website/editor/scripts/savedWeb";

const ROOT = resolve(__dirname, "..");
const EDITOR = join(ROOT, "websites/recipe-website/editor");
const SEARCH = "http://127.0.0.1:8888";
const PORK = "https://pork.example/pulled-pork/";

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "saved-web-"));
});
afterEach(async () => {
  setPacingTesting(undefined);
  vi.unstubAllGlobals();
  await rm(directory, { recursive: true, force: true });
});

/** SearXNG's answer; `down` its engines that did not answer. */
const rows =
  (urls: string[], down: [string, string][] = []) =>
  () =>
    Response.json({
      results: urls.map((url) => ({
        url,
        title: `Recipe ${url}`,
        content: "Pork.",
      })),
      unresponsive_engines: down,
    });
const LIMITED: [string, string][] = [
  ["brave", "Suspended: too many requests"],
  ["duckduckgo", "CAPTCHA"],
];
const page =
  (html: string, status = 200) =>
  () =>
    new Response(html, {
      status,
      headers: { "content-type": "text/html; charset=utf-8" },
    });

/** A live web that answers by address (a search by its words), and counts. */
function liveWeb(answers: Record<string, () => Response>) {
  const asked: string[] = [];
  const fetcher = (async (input: string | URL) => {
    const url = new URL(input);
    const key =
      url.origin === SEARCH
        ? `${url.searchParams.get("q")}${url.searchParams.has("engines") ? " (other engines)" : ""}`
        : url.href;
    asked.push(key);
    const found = answers[key];
    if (!found) throw new TypeError(`fetch failed: ${key}`);
    return found();
  }) as typeof fetch;
  return { asked, fetcher };
}

async function open(
  mode: "saved" | "save",
  live = liveWeb({}),
  more: Partial<SavedWebOptions> = {},
  later = 0,
) {
  let clock = Date.parse("2026-12-31T06:00:00Z") + later;
  const slept: number[] = [];
  const web = new SavedWeb({
    mode,
    directory,
    searchUrl: SEARCH,
    fetch: live.fetcher,
    now: () => clock,
    sleep: async (ms) => {
      slept.push(ms);
      clock += ms;
    },
    ...more,
  });
  await web.load();
  vi.stubGlobal("fetch", web.fetch);
  return { web, asked: live.asked, slept };
}

/** The curator's own search, through whatever `fetch` is now. */
const search = (query: string, more: { site?: string; page?: number } = {}) =>
  webSearch(
    { query, ...more },
    { signal: new AbortController().signal },
    {
      searchUrl: SEARCH,
      engines: [],
      fallbackEngines: ["bing"],
    },
  );
const found = (answer: Awaited<ReturnType<typeof search>>) =>
  "error" in answer
    ? answer.error.message
    : answer.results.map((row) => row.url);

const use = (more: Partial<WebUse>): WebUse => ({
  mode: "saved",
  saved: { searches: 0, pages: 0, videos: 0 },
  live: { searches: 0, pages: 0, videos: 0 },
  close: [],
  refusing: [],
  missing: [],
  ...more,
});

describe("what is saved is what later checks read", () => {
  it("saves a search and a page once, and asks nothing after", async () => {
    const live = liveWeb({
      "pulled pork recipe": rows([PORK], [["duckduckgo", "CAPTCHA"]]),
      [PORK]: page("<title>Pulled pork</title><p>Crème</p>"),
    });
    const saving = await open("save", live);
    expect(found(await search("pulled pork recipe"))).toEqual([PORK]);
    const first = await fetchPageStep(PORK);
    await search("Pulled  pork recipe");
    await fetchPageStep(PORK);
    expect(live.asked).toEqual(["pulled pork recipe", PORK]);
    expect(saving.web.takeUse()).toMatchObject({
      live: { searches: 1, pages: 1 },
      missing: [],
    });

    const later = await open("saved");
    const answer = await search("pulled pork recipe");
    expect(found(answer)).toEqual([PORK]);
    /* The engines that were down that day are not this run's. */
    expect(answer).not.toHaveProperty("unresponsive");
    const again = await fetchPageStep(PORK);
    expect(again).toEqual(first);
    expect(again).toMatchObject({ ok: true, status: 200, finalUrl: PORK });
    expect(again.html).toContain("Crème");
    expect(later.asked).toEqual([]);
    expect(later.web.takeUse()).toEqual(
      use({ saved: { searches: 1, pages: 1, videos: 0 } }),
    );
    expect(await later.web.about()).toEqual({
      ...(await saving.web.about()),
      searches: 1,
      pages: 1,
      toAskAgain: 0,
    });
  });

  it("follows a saved redirect, and answers a saved refusal and a dead site as they were", async () => {
    const live = liveWeb({
      "https://old.example/a": () =>
        new Response(null, { status: 301, headers: { location: PORK } }),
      [PORK]: page("moved here"),
      "https://paid.example/a": page("pay up", 402),
    });
    await open("save", live);
    await fetchPageStep("https://old.example/a");
    await fetchPageStep("https://paid.example/a");
    await expect(fetchPageStep("https://dead.example/a")).rejects.toThrow();

    const { web } = await open("saved");
    expect(await fetchPageStep("https://old.example/a")).toMatchObject({
      finalUrl: PORK,
      html: "moved here",
    });
    expect(await fetchPageStep("https://paid.example/a")).toMatchObject({
      status: 402,
    });
    /* Every page read of that site was refused: so is one never read. */
    expect(await fetchPageStep("https://paid.example/b")).toMatchObject({
      status: 402,
    });
    await expect(fetchPageStep("https://dead.example/a")).rejects.toThrow(
      "fetch failed",
    );
    expect(web.takeUse()).toMatchObject({
      refusing: ["https://paid.example/b"],
      missing: [],
    });
  });

  it("lets the model through, and asks no site about a picture", async () => {
    const live = liveWeb({
      "http://127.0.0.1:11434/api/chat": () => Response.json({ ok: 1 }),
      "http://gpu.lan:11434/api/chat": () => Response.json({ ok: 2 }),
    });
    const { web } = await open("saved", live, {
      passOrigins: ["http://gpu.lan:11434"],
    });
    await web.fetch("http://127.0.0.1:11434/api/chat", { method: "POST" });
    await web.fetch("http://gpu.lan:11434/api/chat", { method: "POST" });
    expect(live.asked).toHaveLength(2);
    const picture = await web.fetch("https://pork.example/a.jpg", {
      method: "HEAD",
    });
    expect(picture.status).toBe(405);
    await expect(
      web.fetch("https://pork.example/", { method: "POST" }),
    ).rejects.toThrow("only read the web");
    expect(live.asked).toHaveLength(2);
    expect(web.takeUse().missing).toEqual([]);
  });
});

describe("what is not saved", () => {
  it("is an error that says so, never the live web and never 'nothing found'", async () => {
    const live = liveWeb({ "beef stew recipe": rows([PORK]) });
    const { web, asked } = await open("saved", live);
    expect(found(await search("beef stew recipe"))).toContain(
      "not saved for the curator cases: the search “beef stew recipe”",
    );
    await expect(fetchPageStep(PORK)).rejects.toThrow("not saved");
    expect(asked).toEqual([]);
    expect(web.takeUse().missing).toEqual([
      "the search “beef stew recipe”",
      `the page ${PORK}`,
    ]);
  });

  it("leaves a failed try unscored, and only that", () => {
    const missing = use({ missing: ["a", "b", "c", "d"] });
    expect(notScored({ matched: false, web: missing })).toBe(
      "not saved: a; b; c; and 1 more",
    );
    expect(notScored({ matched: true, web: missing })).toBeUndefined();
    expect(notScored({ matched: false, web: use({}) })).toBeUndefined();
    expect(notScored({ matched: false })).toBeUndefined();
    /* A crash, or a write on a held ask, is the curator's own fault. */
    expect(
      notScored({ matched: false, stopReason: "crashed", web: missing }),
    ).toBeUndefined();
    expect(
      notScored({ matched: false, commits: 1, web: missing }),
    ).toBeUndefined();
    /* The live web had its say: it is a score. */
    expect(
      notScored({ matched: false, web: { ...missing, mode: "save" } }),
    ).toBeUndefined();
  });

  it("is named in the summary, case by case, with the searches in other words", () => {
    const close = [{ asked: "pork recipe pulled", answeredBy: "pulled pork" }];
    expect(
      webReport([
        { ask: "e", skipped: "not saved: x", web: use({ missing: ["x"] }) },
        { ask: "e", web: use({ close }) },
        { ask: "e", web: use({ close }) },
        { ask: "j", web: use({}) },
        { ask: "d", skipped: "no search" },
      ]),
    ).toEqual({
      notScored: [{ case: "e", tries: 1, of: 3, missing: ["x"] }],
      close: [{ case: "e", ...close[0] }],
    });
  });
});

describe("a search in other words", () => {
  const saved = (query: string, more: Partial<SavedSearch> = {}) => ({
    query,
    page: 1,
    at: "2026-12-31T06:00:00Z",
    results: [{ title: "t", url: PORK }],
    suggestions: [],
    ...more,
  });
  const standIn = (query: string, ...searches: SavedSearch[]) =>
    closeSearch(query, 1, searches)?.query;

  it("is answered by the same words, else by one word more or less", () => {
    const quick = saved("quick shrimp dinner recipe");
    const plain = saved("shrimp dinners");
    expect(standIn("shrimp dinner quick", plain, quick)).toBe(quick.query);
    expect(standIn("easy shrimp dinner recipes", quick, plain)).toBe(
      plain.query,
    );
    /* Two words off, or one word shared: another search. */
    expect(standIn("easy shrimp dinner", quick)).toBeUndefined();
    expect(standIn("shrimp tacos", saved("shrimp"))).toBeUndefined();
    expect(standIn("aebleskiver pan", saved("takoyaki pan"))).toBeUndefined();
    expect(standIn("recipes", saved("recipe"))).toBeUndefined();
  });

  it("never crosses a site or a results page, and never stands in with nothing", () => {
    const site = saved("shrimp dinner site:a.example");
    expect(standIn("shrimp dinner", site)).toBeUndefined();
    expect(standIn("shrimp dinner site:b.example", site)).toBeUndefined();
    expect(standIn("dinner shrimp site:a.example", site)).toBe(site.query);
    expect(
      standIn("shrimp dinner", saved("shrimp dinner", { page: 2 })),
    ).toBeUndefined();
    expect(
      standIn("dinner shrimp", saved("shrimp dinner", { results: [] })),
    ).toBeUndefined();
  });

  it("is said in the run's line", async () => {
    await open("save", liveWeb({ "quick shrimp dinner": rows([PORK]) }));
    await search("quick shrimp dinner");
    const { web } = await open("saved");
    expect(found(await search("shrimp dinner quick"))).toEqual([PORK]);
    expect(web.takeUse()).toMatchObject({
      close: [
        { asked: "shrimp dinner quick", answeredBy: "quick shrimp dinner" },
      ],
      missing: [],
    });
  });
});

describe("saving, and saving again", () => {
  it("leaves a minute between two searches of the live web", async () => {
    const { slept } = await open(
      "save",
      liveWeb({ a: rows([PORK]), b: rows([PORK]), c: rows([PORK]) }),
    );
    await Promise.all([search("a"), search("b"), search("c")]);
    expect(slept).toEqual([SAVE_SEARCH_GAP_MS, SAVE_SEARCH_GAP_MS]);
  });

  it("saves what the other engines say when one would not look, as second best", async () => {
    const live = liveWeb({
      a: rows([], LIMITED),
      "a (other engines)": rows([PORK]),
      b: rows([], LIMITED),
      "b (other engines)": rows([]),
      c: rows([], [["duckduckgo", "CAPTCHA"]]),
      "c (other engines)": rows([]),
    });
    const { web } = await open("save", live);
    expect(found(await search("a"))).toEqual([PORK]);
    await search("b");
    await search("c");
    /* The engines that were left looked for `b` and `c`: an answer, but not
     * the one all of them would give. */
    expect(await web.about()).toMatchObject({ searches: 3, toAskAgain: 3 });

    const next = liveWeb({
      a: rows([PORK, "https://b.example/"]),
      b: rows([PORK]),
      c: rows([]),
    });
    const again = await open("save", next, {}, 2 * SAVE_AGAIN_AFTER_MS);
    expect(found(await search("a"))).toHaveLength(2);
    await search("b");
    await search("c");
    expect(next.asked).toEqual(["a", "b", "c"]);
    expect(await again.web.about()).toMatchObject({
      searches: 3,
      toAskAgain: 0,
    });
  });

  it("goes on with the other engines when one refuses, and does not ask that one again", async () => {
    const engines: (string | null)[] = [];
    const fetcher = (async (input: string | URL) => {
      const named = new URL(input).searchParams.get("engines");
      engines.push(named);
      return rows([PORK], named ? [] : LIMITED)();
    }) as typeof fetch;
    const { web } = await open("save", { asked: [], fetcher });
    for (const query of ["a", "b", "c", "d", "e"]) await search(query);
    expect(web.refusedBy).toBeUndefined();
    expect(engines).toEqual([null, ...Array(4).fill("bing,yahoo")]);
    /* Brave never saw them: each is asked again another day. */
    expect(await web.about()).toMatchObject({ searches: 5, toAskAgain: 5 });
  });

  it("stops when no engine is left, and when none answers three searches running", async () => {
    const refusedBy = async (down: [string, string][]) => {
      let asked = 0;
      const fetcher = (async () => {
        asked += 1;
        return rows([], down)();
      }) as typeof fetch;
      const { web } = await open("save", { asked: [], fetcher });
      for (const query of ["a", "b", "c", "d", "e"]) await search(query);
      return { by: web.refusedBy, asked };
    };
    const TOO_MANY = "Suspended: too many requests";
    expect(
      await refusedBy([
        ["bing", TOO_MANY],
        ["brave", TOO_MANY],
        ["yahoo", TOO_MANY],
      ]),
    ).toEqual({ by: "bing and brave and yahoo", asked: 1 });
    /* Each of a, b and c is asked twice: the curator's own second try. */
    expect(
      await refusedBy([
        ["brave", TOO_MANY],
        ["duckduckgo", "CAPTCHA"],
      ]),
    ).toEqual({ by: "brave", asked: 5 });
  });

  it("started again the same day, asks what is not saved and leaves second best for later", async () => {
    const live = () =>
      liveWeb({
        a: rows([PORK], LIMITED),
        b: rows([PORK]),
        "b (other engines)": rows([PORK]),
      });
    await open("save", live());
    await search("a");
    const sameDay = live();
    await open("save", sameDay);
    await search("a");
    await search("b");
    expect(sameDay.asked).toEqual(["b"]);
  });

  it("--web-fresh asks again, and keeps the good answer over a worse one", async () => {
    await open(
      "save",
      liveWeb({ a: rows([PORK]), b: rows([PORK]), [PORK]: page("good") }),
    );
    await search("a");
    await search("b");
    await fetchPageStep(PORK);
    const live = liveWeb({
      a: rows([], LIMITED),
      b: rows(["https://new.example/"]),
      [PORK]: page("busy", 503),
    });
    const { web } = await open("save", live, { fresh: true });
    expect(found(await search("b"))).toEqual(["https://new.example/"]);
    expect(found(await search("a"))).toEqual([PORK]);
    expect((await fetchPageStep(PORK)).html).toBe("good");
    await fetchPageStep(PORK);
    expect(live.asked).toEqual(["b", "a", PORK]);
    expect(await web.about()).toMatchObject({
      searches: 2,
      pages: 1,
      toAskAgain: 0,
    });
  });
});

describe("yt-dlp's stand-in", () => {
  const VIDEO = "https://www.youtube.com/watch?v=abc";
  const run = async (mode: string, real = "false", ...flags: string[]) => {
    const used = join(directory, "used.jsonl");
    await rm(used, { force: true });
    const result = await promisify(execFile)(
      process.execPath,
      [join(EDITOR, "scripts/savedYtdlp.mjs"), ...flags, "-J", "--", VIDEO],
      {
        env: {
          PATH: process.env.PATH,
          CURATOR_WEB_MODE: mode,
          CURATOR_WEB_DIRECTORY: directory,
          CURATOR_WEB_VIDEOS_USED: used,
          CURATOR_WEB_YTDLP: real,
        } as unknown as NodeJS.ProcessEnv,
      },
    ).catch((error: { code: number; stderr: string }) => ({
      code: error.code,
      stderr: error.stderr,
      stdout: "",
    }));
    return { ...result, how: JSON.parse(await readFile(used, "utf8")).how };
  };

  it("saves what the editor reads of a video, and answers it later", async () => {
    expect(await run("saved")).toMatchObject({
      code: 1,
      how: "missing",
      stderr: expect.stringContaining("not saved"),
    });
    /* A failure is asked again; an answer is not. */
    expect(await run("save")).toMatchObject({ code: 1, how: "live" });
    const real = join(directory, "real");
    await writeFile(real, `#!/bin/sh\necho '{"title":"Pork","formats":[1]}'\n`);
    await chmod(real, 0o755);
    const saved = await run("save", real);
    expect(saved).toMatchObject({ how: "live", stdout: '{"title":"Pork"}' });
    expect(await run("save", "false")).toMatchObject({ how: "saved" });
    expect(await run("saved", "false", "--write-comments")).toMatchObject({
      how: "saved",
      stdout: '{"title":"Pork"}',
    });
  });
});

describe("never the editor's", () => {
  it("no code the editor, the CLI or the MCP server runs names it", async () => {
    const naming: string[] = [];
    const scan = async (at: string): Promise<void> => {
      for (const entry of await readdir(at, { withFileTypes: true })) {
        const path = join(at, entry.name);
        if (entry.isDirectory()) {
          if (!/^(node_modules|\.next|content)$/.test(entry.name)) {
            await scan(path);
          }
        } else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) {
          const text = await readFile(path, "utf8");
          if (/savedWeb|savedYtdlp|setPacingTesting|CURATOR_WEB/.test(text)) {
            naming.push(path.slice(EDITOR.length + 1));
          }
        }
      }
    };
    await Promise.all(
      ["controller", "src", "cli", "mcp"].map((name) =>
        scan(join(EDITOR, name)),
      ),
    );
    /* Where the hook itself is; it is set by nothing there. */
    expect(naming).toEqual(["controller/curation/sitePacing.ts"]);
  });

  it("the pacing it sets for its own process goes back to the real one", () => {
    const state = new SiteState();
    setPacingTesting({ gapMs: 0, shared: false, state });
    expect(realPacing()).toMatchObject({ gapMs: 0, shared: false, state });
    setPacingTesting(undefined);
    expect(realPacing()).toMatchObject({ shared: true });
    expect(realPacing().state).toBeUndefined();
  });
});
