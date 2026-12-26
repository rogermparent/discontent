// @vitest-environment node
//
// The cookbook shelf: one file per paper cookbook under `books/` in a real
// git repository, and the photo of an index page read into it. The book, its
// index and its photos are made up; the model is the Playwright stand-in.

import {
  mkdtemp,
  pathExists,
  readFile,
  readdir,
  rm,
  writeFile,
} from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { simpleGit, type SimpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import {
  addBook,
  addBookLine,
  addBookLines,
  changeBookLine,
  readBook,
  readBookShelf,
  removeBook,
  renameBook,
} from "../websites/recipe-website/editor/controller/books/store";
import { bookReadings } from "../websites/recipe-website/editor/controller/books/readings";
import { changesOnlyUnindexed } from "../websites/recipe-website/editor/controller/curation/unindexed";
import {
  jobLabel,
  jobResources,
  jobTier,
  runSpec,
  type JobSpec,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import { storePhotos } from "../websites/recipe-website/editor/controller/jobs/photos";
import { listJobs } from "../websites/recipe-website/editor/controller/jobs/store";
import {
  sentPhotoKey,
  standInChat,
} from "../websites/recipe-website/editor/playwright/fixtures/llm/standInModel";
import { bookLineKey } from "recipe-website-common/util/bookIndex";

const MODEL_URL = "http://model.test:11434";

const INDEX_PAGE = `Beans
  black, soup, 112
  white, stew, 98, 101
Braised short ribs, 214
Buns, cinnam[?]n, 13`;

let contentDirectory: string;
let jobsDir: string;
let git: SimpleGit;
let ctx: CurationContext;
let signedIn: string | null = null;

vi.mock("recipe-editor/controller/actions/shared", () => ({
  authenticateUser: async () => signedIn,
}));
vi.mock("recipe-editor/controller/apiContext", () => ({
  curationContextFor: (email: string) => ({
    contentDirectory,
    author: { name: email, email },
  }),
}));
const {
  addBookAction,
  changeBookLineAction,
  pasteIndexAction,
  readIndexPhotosAction,
  readPhotoAgainAction,
} = await import("../websites/recipe-website/editor/controller/actions/books");

const head = async () => (await git.revparse(["HEAD"])).trim();
const subject = async () => (await git.log()).latest!.message;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "books-"));
  jobsDir = await mkdtemp(join(tmpdir(), "books-jobs-"));
  git = simpleGit({ baseDir: contentDirectory });
  await git.init();
  await git.addConfig("user.email", "curator@test.local");
  await git.addConfig("user.name", "Test Curator");
  await git.addConfig("commit.gpgsign", "false");
  await writeFile(
    join(contentDirectory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await git.add(".");
  await git.commit("Initial commit");
  ctx = {
    contentDirectory,
    author: { name: "Test Curator", email: "curator@test.local" },
  };
  signedIn = "cook@test.local";
  vi.stubEnv("RECIPE_JOBS_DIR", jobsDir);
  vi.stubEnv("RECIPE_QUEUE_DIR", join(jobsDir, "queue"));
  vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
  vi.stubEnv("RECIPE_LLM_VISION_MODEL", "stand-in-vision");
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
  await rm(jobsDir, { recursive: true, force: true });
});

describe("the shelf", () => {
  it("is empty, and makes no directory, before the first book", async () => {
    expect(await readBookShelf(ctx)).toEqual({ books: [], unreadable: 0 });
    expect(await pathExists(join(contentDirectory, "books"))).toBe(false);
  });

  it("keeps a book as one file, a line of its index to a line", async () => {
    const before = await head();
    const { id } = await addBook(ctx, {
      title: "  The Made-up\n Kitchen ",
      author: "A. Nobody",
    });
    expect(await subject()).toBe("Add cookbook: The Made-up Kitchen");
    await addBookLines(ctx, id, [
      { text: "Braised short ribs", pages: "214" },
      { text: "black, soup", under: "Beans", pages: "112", check: true },
    ]);
    expect(await subject()).toBe("Add 2 index lines: The Made-up Kitchen");
    expect(
      await readFile(join(contentDirectory, "books", `${id}.json`), "utf8"),
    ).toBe(`{
  "title": "The Made-up Kitchen",
  "author": "A. Nobody",
  "lines": [
    {"text":"black, soup","under":"Beans","pages":"112","check":true},
    {"text":"Braised short ribs","pages":"214"}
  ]
}
`);
    expect((await git.status()).isClean()).toBe(true);
    /* A synced book rebuilds no index. */
    expect(
      await changesOnlyUnindexed(contentDirectory, before, await head()),
    ).toBe(true);
  });

  it("commits nothing for lines it has already", async () => {
    const { id } = await addBook(ctx, { title: "Twice" });
    const line = { text: "Peach pie", pages: "300" };
    expect(await addBookLines(ctx, id, [line])).toEqual({ added: 1, total: 1 });
    const before = await head();
    expect(await addBookLines(ctx, id, [line])).toEqual({ added: 0, total: 1 });
    expect(await head()).toBe(before);
  });

  it("fixes and removes a line by what it says", async () => {
    const { id } = await addBook(ctx, { title: "Fixes" });
    const line = { text: "Roast d[?]ck", pages: "77", check: true as const };
    await addBookLines(ctx, id, [line, { text: "Rice", pages: "12" }]);
    await changeBookLine(ctx, id, bookLineKey(line), {
      text: "Roast duck",
      under: "",
      pages: "77 ,79",
    });
    expect((await readBook(ctx, id))!.lines).toEqual([
      { text: "Rice", pages: "12" },
      { text: "Roast duck", pages: "77, 79" },
    ]);
    await expect(
      changeBookLine(ctx, id, bookLineKey(line), null),
    ).rejects.toThrow("has changed since");
    await changeBookLine(
      ctx,
      id,
      bookLineKey({ text: "Rice", pages: "12" }),
      null,
    );
    expect((await readBook(ctx, id))!.lines).toHaveLength(1);
  });

  it("refuses a book twice, an empty title and a page that is none", async () => {
    const { id } = await addBook(ctx, { title: "Once" });
    await expect(addBook(ctx, { title: "ONCE" })).rejects.toThrow(
      "already on your shelf",
    );
    await expect(addBook(ctx, { title: " " })).rejects.toThrow();
    await expect(
      addBookLine(ctx, id, { text: "Soup", pages: "twelve" }),
    ).rejects.toThrow();
    await renameBook(ctx, id, { title: "Once more", author: "" });
    expect(await readBook(ctx, id)).toMatchObject({ title: "Once more" });
    await removeBook(ctx, id);
    expect(await readBook(ctx, id)).toBeUndefined();
    expect(await readBook(ctx, "../../etc/passwd")).toBeUndefined();
  });

  it("says when a file can't be read, and keeps the other books", async () => {
    await addBook(ctx, { title: "Whole" });
    const { id } = await addBook(ctx, { title: "Mid-merge" });
    await writeFile(
      join(contentDirectory, "books", `${id}.json`),
      "<<<<<<< HEAD\n{}",
    );
    const shelf = await readBookShelf(ctx);
    expect(shelf.books.map(({ title }) => title)).toEqual(["Whole"]);
    expect(shelf.unreadable).toBe(1);
  });
});

/** A made-up photo: a plain picture, a colour to a page. */
async function photo(name: string, shade: number): Promise<File> {
  const bytes = await sharp({
    create: {
      width: 120,
      height: 80,
      channels: 3,
      background: { r: shade, g: 240, b: 230 },
    },
  })
    .jpeg()
    .toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}

/** The stand-in model behind `fetch`; every chat it was asked. */
async function stubModel(pages: [File, string][]) {
  const transcripts: Record<string, string> = {};
  for (const [file, text] of pages) {
    transcripts[await sentPhotoKey(new Uint8Array(await file.arrayBuffer()))] =
      text;
  }
  const asked: { system: string; model: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.origin !== MODEL_URL) {
        throw new Error(`unexpected fetch: ${String(input)}`);
      }
      if (url.pathname !== "/api/chat") return Response.json({ models: [] });
      const body = JSON.parse(String(init?.body));
      asked.push({ system: body.messages[0].content, model: body.model });
      return Response.json(standInChat(body, { transcripts }));
    }),
  );
  return asked;
}

describe("reading a photo of an index page", () => {
  const spec = async (
    book: string,
    file: File,
    model: "local" | "claude" = "local",
  ): Promise<Extract<JobSpec, { kind: "book-index" }>> => {
    const [stored] = await storePhotos(jobsDir, [file]);
    return {
      kind: "book-index",
      contentDirectory,
      author: ctx.author,
      book,
      title: "Photographed",
      photos: [stored],
      model,
    };
  };

  it("keeps the dishes and pages, and asks for an index", async () => {
    const page = await photo("index-1.jpg", 200);
    const asked = await stubModel([[page, INDEX_PAGE]]);
    const { id } = await addBook(ctx, { title: "Photographed" });
    const result = await runSpec(await spec(id, page));
    expect(result).toMatchObject({
      found: 4,
      added: 4,
      check: 1,
      model: "stand-in-vision",
    });
    expect((await readBook(ctx, id))!.lines).toEqual([
      { text: "black, soup", under: "Beans", pages: "112" },
      { text: "white, stew", under: "Beans", pages: "98, 101" },
      { text: "Braised short ribs", pages: "214" },
      { text: "Buns, cinnam[?]n", pages: "13", check: true },
    ]);
    expect(asked[0].system).toContain("index at the back of a cookbook");
    expect(await subject()).toBe("Add 4 index lines: Photographed");
    expect(await bookReadings(ctx, id)).toEqual([
      {
        job: result.job,
        photo: "index-1.jpg",
        model: "local",
        state: "read",
        found: 4,
        added: 4,
        check: 1,
      },
    ]);
    /* Read again, the page's text is still here: no model is asked. */
    const chats = asked.length;
    expect(await runSpec(await spec(id, page))).toMatchObject({ added: 0 });
    expect(asked).toHaveLength(chats);
  });

  it("keeps nothing of a page that is no index", async () => {
    const page = await photo("recipe.jpg", 150);
    const words =
      "Tomato soup\nServes 4\n1 onion, chopped\nWarm the oil in a pan.\nAdd the tomatoes and simmer.";
    await stubModel([[page, words]]);
    const { id } = await addBook(ctx, { title: "Photographed" });
    const before = await head();
    await expect(runSpec(await spec(id, page))).rejects.toThrow(
      "No index lines were found",
    );
    expect(await head()).toBe(before);
    expect(await readdir(join(jobsDir, "photos"))).toHaveLength(1);
    expect(await bookReadings(ctx, id)).toMatchObject([
      { state: "failed", photo: "recipe.jpg" },
    ]);
  });

  it("is a batch job named for the book, on the GPU only when it is free to read", async () => {
    const page = await spec("x", await photo("p.jpg", 90));
    expect(jobLabel(page)).toBe("index page p.jpg of Photographed");
    expect(jobTier(page)).toBe("batch");
    expect(jobResources(page)).toEqual(["gpu"]);
    expect(jobResources({ ...page, model: "claude" })).toEqual([]);
  });
});

describe("the pages' actions", () => {
  const settled = async () => {
    await vi.waitFor(
      async () => {
        const jobs = await listJobs(jobsDir);
        expect(jobs.length).toBeGreaterThan(0);
        expect(
          jobs.filter(({ status }) => ["queued", "running"].includes(status)),
        ).toEqual([]);
      },
      { timeout: 10_000 },
    );
    return listJobs(jobsDir);
  };

  it("adds a book, and reads pasted words with no model", async () => {
    const added = await addBookAction({ title: "Pasted", author: "" });
    const id = "ok" in added ? added.id! : "";
    expect(await pasteIndexAction(id, INDEX_PAGE)).toEqual({
      ok: true,
      said: "4 lines added",
    });
    expect(await pasteIndexAction(id, `${INDEX_PAGE}\nRice, 12`)).toEqual({
      ok: true,
      said: "5 lines read, 1 new",
    });
    expect(await pasteIndexAction(id, "Dear diary")).toMatchObject({
      error: expect.stringContaining("No index lines"),
    });
    expect((await git.log()).latest!.author_email).toBe("cook@test.local");
  });

  it("reads each photo as its own job, free unless Claude was picked", async () => {
    const one = await photo("one.jpg", 10);
    const two = await photo("two.jpg", 60);
    await stubModel([
      [one, "Rice, 12\nRolls, 14"],
      [two, "Soup, 20"],
    ]);
    const { id } = await addBook(ctx, { title: "By photo" });
    const form = new FormData();
    form.append("photos", one);
    form.append("photos", two);
    expect(await readIndexPhotosAction(id, form)).toEqual({ ok: true });
    const jobs = await settled();
    expect(jobs.map(({ spec }) => (spec as { model: string }).model)).toEqual([
      "local",
      "local",
    ]);
    expect((await readBook(ctx, id))!.lines).toHaveLength(3);
    /* Claude is not set up here, and saying so starts nothing. */
    form.set("model", "claude");
    expect(await readIndexPhotosAction(id, form)).toEqual({
      error: "Claude isn't set up in this editor.",
    });
    expect(await listJobs(jobsDir)).toHaveLength(2);
  });

  it("tries a photo again, which then shows once", async () => {
    const page = await photo("blurred.jpg", 30);
    await stubModel([]);
    const { id } = await addBook(ctx, { title: "Again" });
    const form = new FormData();
    form.append("photos", page);
    await readIndexPhotosAction(id, form);
    await settled();
    const [failed] = await bookReadings(ctx, id);
    expect(failed).toMatchObject({ state: "failed", photo: "blurred.jpg" });
    await stubModel([[page, "Rice, 12"]]);
    expect(await readPhotoAgainAction(failed.job, "local")).toEqual({
      ok: true,
    });
    await settled();
    expect(await bookReadings(ctx, id)).toMatchObject([
      { state: "read", added: 1 },
    ]);
  });

  it("changes nothing for anyone signed out", async () => {
    signedIn = null;
    const before = await head();
    for (const answer of [
      await addBookAction({ title: "No", author: "" }),
      await changeBookLineAction("x", "y", null),
      await pasteIndexAction("x", "Rice, 12"),
    ]) {
      expect(answer).toEqual({ error: "Sign in to change your cookbooks." });
    }
    expect(await head()).toBe(before);
  });
});
