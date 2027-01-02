// @vitest-environment node
//
// `GET /api/shopping/events` (`docs/shopping-live.md`), through the route
// itself: a stream says the list's version when it opens and again when the
// list changes, whoever wrote it, and stops when the page goes.
import { mkdtemp, outputFile, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simpleGit } from "simple-git";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";

import { auth } from "./stub_auth.js";
import {
  addTokenToUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";
import {
  addToShopping,
  createShoppingList,
  patchShopping,
  readShoppingVersion,
} from "../websites/recipe-website/editor/controller/curation/shopping";
import { loadShoppingList } from "../websites/recipe-website/editor/controller/actions/shopping";

const { GET } =
  await import("../websites/recipe-website/editor/src/app/api/shopping/events/route");

const EDITOR = "admin@nextmail.com";
let contentDirectory: string;
let token: string;
let aborts: AbortController[];

const ctx = () => ({
  contentDirectory,
  author: { name: EDITOR, email: EDITOR },
});

function ask(query = "", bearer: string | undefined = token) {
  const abort = new AbortController();
  aborts.push(abort);
  return GET(
    new Request(`http://editor/api/shopping/events${query}`, {
      headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
      signal: abort.signal,
    }),
  );
}

/** The stream's versions, one a call; `undefined` once it has ended. */
function versions(response: Response) {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  return async (): Promise<string | undefined> => {
    for (;;) {
      const match = /event: (\w+)\ndata: (.*)\n\n/.exec(text);
      if (match) {
        text = text.slice(match.index + match[0].length);
        if (match[1] === "version") return match[2];
        continue;
      }
      const { done, value } = await reader.read();
      if (done) return undefined;
      text += decoder.decode(value, { stream: true });
    }
  };
}

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "shopping-events-"));
  const git = simpleGit({ baseDir: contentDirectory });
  await git.init();
  await git.addConfig("user.email", "curator@test.local");
  await git.addConfig("user.name", "Test Curator");
  await git.addConfig("commit.gpgsign", "false");
  await writeFile(join(contentDirectory, ".gitignore"), "users\n");
  await git.add(".");
  await git.commit("Initial commit");
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  auth.mockReset();
  auth.mockResolvedValue(null);
  await writeUser(contentDirectory, { email: EDITOR, password: "hashed" });
  token = await addTokenToUser(contentDirectory, EDITOR, "events", {
    scope: "read",
  });
  aborts = [];
});

afterEach(async () => {
  for (const abort of aborts) abort.abort();
  vi.unstubAllEnvs();
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("GET /api/shopping/events", () => {
  it("is nobody's but the owner's, and only for a list there is", async () => {
    expect((await ask("", "")).status).toBe(401);
    expect((await ask("?list=no-such-list")).status).toBe(404);
  });

  it("is a stream nothing holds back or keeps", async () => {
    const response = await ask();
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.headers.get("cache-control")).toContain("no-transform");
  });

  it("says how many have the list in view, as each comes and goes", async () => {
    const said = (response: Response) => {
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let text = "";
      return async (pages: number) => {
        while (!text.includes(`event: here\ndata: ${pages}\n`)) {
          const { done, value } = await reader.read();
          if (done) throw new Error(`ended before ${pages}: ${text}`);
          text += decoder.decode(value, { stream: true });
        }
        text = "";
      };
    };
    const one = said(await ask());
    await one(1);
    const two = said(await ask());
    await two(2);
    await one(2);
    aborts[1]!.abort();
    await one(1);
  });

  it("says the version as it opens, then each tick to every phone at once", async () => {
    const { added } = await addToShopping(ctx(), { items: ["eggs", "milk"] });
    const [one, two] = [versions(await ask()), versions(await ask())];
    const before = await readShoppingVersion(ctx());
    expect(await one()).toBe(before);
    expect(await two()).toBe(before);

    const started = Date.now();
    await patchShopping(ctx(), { check: [added[0]!.id] });
    const after = await one();
    expect(after).not.toBe(before);
    expect(await two()).toBe(after);
    /* Told by the write itself, not found by the two-second look. */
    expect(Date.now() - started).toBeLessThan(1500);
    /* What a read now answers is that version: heard once, read once. */
    auth.mockResolvedValue({ user: { email: EDITOR } });
    const state = await loadShoppingList("main");
    expect(state).toMatchObject({ version: after });
    /* Unticked again is another version, never the first. */
    await patchShopping(ctx(), { uncheck: [added[0]!.id] });
    const last = await one();
    expect([before, after]).not.toContain(last);
  });

  it("hears a write from outside this process", async () => {
    const { added } = await addToShopping(ctx(), { items: ["eggs"] });
    const next = versions(await ask());
    const before = await next();
    await writeFileAtomic(
      join(contentDirectory, "shopping", "items", `${added[0]!.id}.json`),
      JSON.stringify({ ...added[0], checked: true }),
    );
    expect(await next()).not.toBe(before);
  });

  it("hears a list's first line, before it had a folder", async () => {
    const next = versions(await ask());
    const before = await next();
    await addToShopping(ctx(), { items: ["eggs"] });
    expect(await next()).not.toBe(before);
  });

  it("hears a saved list's own lines", async () => {
    const { list } = await createShoppingList(ctx(), { name: "Party" });
    const next = versions(await ask(`?list=${list.id}`));
    const before = await next();
    await addToShopping(
      { ...ctx(), shoppingList: list.id },
      { items: ["ice"] },
    );
    expect(await next()).not.toBe(before);
  });

  it("hears what's on hand change", async () => {
    const next = versions(await ask());
    const before = await next();
    await outputFile(
      join(contentDirectory, "inventory", "on-hand.json"),
      JSON.stringify({ items: ["eggs"] }),
    );
    expect(await next()).not.toBe(before);
  });

  it("ends when the page goes", async () => {
    const next = versions(await ask());
    await next();
    aborts[0]!.abort();
    expect(await next()).toBeUndefined();
  });

  it("ends when the server is told to stop, which would wait for it", async () => {
    /* Next's own listener, which ends the process. */
    const nexts = vi.fn();
    process.on("SIGTERM", nexts);
    delete (globalThis as Record<symbol, unknown>)[
      Symbol.for("recipe-editor/versionStreams")
    ];
    const before = process.listeners("SIGTERM");
    try {
      const next = versions(await ask());
      await next();
      const added = process
        .listeners("SIGTERM")
        .filter((listener) => !before.includes(listener));
      expect(added).toHaveLength(1);
      added[0]!("SIGTERM");
      expect(await next()).toBeUndefined();
    } finally {
      process.off("SIGTERM", nexts);
    }
  });
});
