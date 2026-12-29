// @vitest-environment node
//
// Two copies of a site that were both changed, joined record by record, kept
// the same through a shared repository, and read back as one timeline. Over
// scratch folders and a made-up list; never real content.

import { mkdtemp, outputJson, readJson, rm, writeFile } from "fs-extra";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createContent } from "@discontent/cms/content/createContent";
import { deleteContent } from "@discontent/cms/content/deleteContent";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import type {
  AnyContentTypeConfig,
  ContentTypeConfig,
} from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import {
  joinCopies,
  JoinRefusal,
  type JoinChoices,
} from "@discontent/cms/git/joinCopies";
import { startHistory } from "@discontent/cms/git/keepHistory";
import { runGit } from "@discontent/cms/git/run";
import { countUnsent, syncCopies } from "@discontent/cms/git/syncCopies";
import { readTimeline } from "@discontent/cms/git/timeline";
import { recordsAtSave, timelineLines } from "@discontent/cms/git/timelineView";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

interface Chore {
  title: string;
  done: boolean;
  note?: string;
  tags?: string[];
  date: number;
}

const chores: ContentTypeConfig<Chore, Chore, [number, string]> = {
  contentType: "chore",
  dataDirectory: "chores/data",
  indexDirectory: "chores/index",
  dataFilename: "chore.json",
  buildIndexValue: (data) => data,
  buildIndexKey: (slug, data) => [data.date, slug],
  taxonomies: [{ name: "tag", field: "tags", version: "1" }],
};
const types = [chores] as unknown as AnyContentTypeConfig[];

let root: string;
let maya: string;
let leo: string;
let clock = 0;
const who = (dir: string) => (dir === maya ? "Maya" : "Leo");
const author = (dir: string) => ({
  name: who(dir),
  email: `${who(dir).toLowerCase()}@example.com`,
});
const file = (dir: string, slug: string) =>
  join(dir, "chores/data", slug, "chore.json");

/** Each save a minute after the last, whoever makes it. */
const minute = () => {
  const at = `${1_790_000_000 + clock++ * 60} +0000`;
  process.env.GIT_AUTHOR_DATE = at;
  process.env.GIT_COMMITTER_DATE = at;
};

async function add(dir: string, slug: string, data: Partial<Chore> = {}) {
  minute();
  await createContent({
    config: chores,
    slug,
    data: { title: slug, done: false, date: clock, ...data },
    contentDirectory: dir,
    author: author(dir),
    commitMessage: `Add ${slug}`,
  });
}

async function change(dir: string, slug: string, patch: Partial<Chore>) {
  minute();
  const now = (await readJson(file(dir, slug))) as Chore;
  await updateContent({
    config: chores,
    slug,
    currentSlug: slug,
    currentIndexKey: [now.date, slug],
    data: { ...now, ...patch },
    contentDirectory: dir,
    author: author(dir),
    commitMessage: `Change ${slug}`,
  });
}

async function drop(dir: string, slug: string) {
  minute();
  const now = (await readJson(file(dir, slug))) as Chore;
  await deleteContent({
    config: chores,
    slug,
    indexKey: [now.date, slug],
    contentDirectory: dir,
    author: author(dir),
    commitMessage: `Delete ${slug}`,
  });
}

const sync = (dir: string, choices?: JoinChoices) => {
  minute();
  return syncCopies(dir, { types, author: author(dir), choices });
};
const listed = async (dir: string) =>
  Object.fromEntries(
    (
      await readContentIndex({ config: chores, contentDirectory: dir })
    ).entries.map(({ key, value }) => [key[1], value]),
  );
const head = async (dir: string) =>
  (await runGit(dir, ["rev-parse", "HEAD"])).trim();
const status = (dir: string) => runGit(dir, ["status", "--porcelain"]);

beforeEach(async () => {
  clock = 0;
  root = await mkdtemp(join(tmpdir(), "join-copies-"));
  maya = join(root, "maya");
  leo = join(root, "leo");
  const shared = join(root, "shared.git");
  await runGit(root, ["init", "-q", "--bare", "-b", "main", shared]);
  minute();
  await startHistory(maya, {
    ignore: derivedContentPaths(types),
    committer: "Maya",
    author: author(maya),
  });
  await runGit(maya, ["remote", "add", "origin", shared]);
  for (const slug of ["wood", "lamp", "map"]) await add(maya, slug);
  expect((await sync(maya)).state).toBe("synced");
  await runGit(root, ["clone", "-q", shared, leo]);
  await runGit(leo, ["config", "user.name", "Leo"]);
  await runGit(leo, ["config", "user.email", "leo@example.com"]);
}, 30_000);

afterEach(async () => {
  delete process.env.GIT_AUTHOR_DATE;
  delete process.env.GIT_COMMITTER_DATE;
  await closeCachedEnvironments();
  await rm(root, { recursive: true, force: true });
});

/** Leo sends first, then Maya joins and sends, then Leo takes it. */
async function bothSync() {
  const results = [await sync(leo), await sync(maya), await sync(leo)];
  expect(results.map(({ state }) => state)).toEqual(Array(3).fill("synced"));
  expect(await head(leo)).toBe(await head(maya));
  expect(await status(maya)).toBe("");
  expect(await status(leo)).toBe("");
}

describe("two copies, both changed", () => {
  it("joins different records, and the lists follow on both", async () => {
    await change(maya, "wood", { done: true });
    await add(maya, "games");
    await change(leo, "lamp", { done: true });
    await drop(leo, "map");
    expect(await countUnsent(maya)).toBe(2);
    await bothSync();
    for (const dir of [maya, leo]) {
      const list = await listed(dir);
      expect(Object.keys(list).sort()).toEqual(["games", "lamp", "wood"]);
      expect(list.wood.done && list.lamp.done).toBe(true);
    }
    expect(await countUnsent(maya)).toBe(0);
  });

  it("joins two changes to one record, where git alone stops", async () => {
    await change(maya, "wood", { note: "Cash only" });
    await change(leo, "wood", { done: true });
    /* The premise: these two are neighbours in the file. */
    await runGit(maya, ["fetch", "-q", leo, "main:refs/heads/leo"]);
    await expect(
      runGit(maya, ["merge-tree", "--write-tree", "HEAD", "leo"]),
    ).rejects.toThrow();
    await bothSync();
    expect((await listed(leo)).wood).toMatchObject({
      note: "Cash only",
      done: true,
    });
  });

  it("joins what each added to a set of words", async () => {
    await change(maya, "wood", { tags: ["trip"] });
    await bothSync();
    await change(maya, "wood", { tags: ["trip", "farm"] });
    await change(leo, "wood", { tags: ["cash"] });
    await bothSync();
    expect((await listed(maya)).wood.tags?.toSorted()).toEqual([
      "cash",
      "farm",
    ]);
  });

  it("asks when both changed one field, and changes nothing until told", async () => {
    await change(maya, "wood", { title: "Firewood, two bundles", done: true });
    await change(leo, "wood", { title: "Oak", note: "Farm stand" });
    await sync(leo);
    const before = await head(maya);
    const asked = await sync(maya);
    expect(asked).toMatchObject({
      state: "clash",
      clashes: [
        {
          path: "chores/data/wood/chore.json",
          contentType: "chore",
          slug: "wood",
          fields: [
            { field: "title", ours: "Firewood, two bundles", theirs: "Oak" },
          ],
        },
      ],
    });
    expect(await head(maya)).toBe(before);
    expect(await status(maya)).toBe("");
    /* A save in between is no trouble: nothing is half merged. */
    await change(maya, "lamp", { done: true });
    const settled = await sync(maya, {
      "chores/data/wood/chore.json": { title: "theirs" },
    });
    expect(settled.state).toBe("synced");
    expect((await listed(maya)).wood).toMatchObject({
      title: "Oak",
      note: "Farm stand",
      done: true,
    });
  });

  it("asks when one deleted what the other changed", async () => {
    await drop(maya, "wood");
    await change(leo, "wood", { done: true });
    await sync(leo);
    const asked = await sync(maya);
    expect(asked).toMatchObject({
      state: "clash",
      clashes: [{ slug: "wood", deletedBy: "ours", theirs: { done: true } }],
    });
    await sync(maya, { "chores/data/wood/chore.json": "theirs" });
    expect((await listed(maya)).wood.done).toBe(true);
    await sync(leo);
    expect(await head(leo)).toBe(await head(maya));

    await drop(maya, "lamp");
    await change(leo, "lamp", { done: true });
    await sync(leo);
    await sync(maya, { "chores/data/lamp/chore.json": "ours" });
    expect((await listed(maya)).lamp).toBeUndefined();
    expect(await status(maya)).toBe("");
  });

  it("says when the shared repository can't be reached, and saves wait", async () => {
    await change(maya, "wood", { done: true });
    await runGit(maya, ["remote", "set-url", "origin", join(root, "none.git")]);
    expect((await sync(maya)).state).toBe("unreachable");
    expect(await countUnsent(maya)).toBe(1);
  });

  it("never writes over a file changed by hand", async () => {
    await change(leo, "wood", { done: true });
    await sync(leo);
    await writeFile(file(maya, "wood"), '{"title":"by hand"}');
    await expect(sync(maya)).rejects.toThrow(JoinRefusal);
    expect(await readJson(file(maya, "wood"))).toEqual({ title: "by hand" });
  });

  it("asks for a side of a file that is no record", async () => {
    await outputJson(join(maya, "about.json"), { a: 1 });
    await runGit(maya, ["add", "about.json"]);
    await runGit(maya, ["commit", "-qm", "about"]);
    await outputJson(join(leo, "about.json"), { a: 2 });
    await runGit(leo, ["add", "about.json"]);
    await runGit(leo, ["commit", "-qm", "about"]);
    await runGit(maya, ["fetch", "-q", leo, "main:refs/heads/leo"]);
    const asked = await joinCopies(maya, { theirs: "leo", types });
    expect(asked).toMatchObject({
      state: "clash",
      clashes: [{ path: "about.json", fields: [] }],
    });
    await joinCopies(maya, {
      theirs: "leo",
      types,
      choices: { "about.json": "theirs" },
    });
    expect(await readJson(join(maya, "about.json"))).toEqual({ a: 2 });
  });
});

describe("the timeline", () => {
  const titles = (
    timeline: Awaited<ReturnType<typeof readTimeline>>,
    save: string,
  ) =>
    [...recordsAtSave(timeline)(save)]
      .map(([key, version]) => {
        const { done } = timeline.versions[version] as unknown as Chore;
        return `${key}${done ? " done" : ""}`;
      })
      .sort();

  it("gives the records as each copy had them, and one line again after", async () => {
    await change(maya, "wood", { done: true });
    await change(leo, "lamp", { done: true });
    await drop(maya, "map");
    await bothSync();
    await add(leo, "ice");

    const timeline = await readTimeline(leo, types);
    const { points, branches } = timelineLines(timeline);
    expect(points.map(({ save, lane }) => [save.by, lane])).toEqual([
      ["Maya", 0],
      ["Maya", 0],
      ["Maya", 0],
      ["Maya", 0],
      ["Maya", 0],
      ["Leo", 1],
      ["Maya", 0],
      ["Maya", 0],
      ["Leo", 0],
    ]);
    expect(branches).toEqual([{ lane: 1, points: [5], from: 3, to: 7 }]);

    const at = (place: number) => titles(timeline, points[place].save.id);
    expect(at(0)).toEqual([]);
    expect(at(3)).toEqual(["chore/lamp", "chore/map", "chore/wood"]);
    /* Apart: Leo's list still has the map, and Maya's wood isn't done. */
    expect(at(5)).toEqual(["chore/lamp done", "chore/map", "chore/wood"]);
    expect(at(6)).toEqual(["chore/lamp", "chore/wood done"]);
    expect(at(7)).toEqual(["chore/lamp done", "chore/wood done"]);
    expect(at(8)).toEqual(["chore/ice", "chore/lamp done", "chore/wood done"]);
  });

  it("starts from the records as they stood where it is cut short", async () => {
    await change(maya, "wood", { done: true });
    await change(maya, "lamp", { done: true });
    const timeline = await readTimeline(maya, types, { limit: 1 });
    expect(timeline.more).toBe(true);
    expect(timeline.saves).toHaveLength(1);
    expect(titles(timeline, timeline.saves[0].id)).toEqual([
      "chore/lamp done",
      "chore/map",
      "chore/wood done",
    ]);
    expect(titles(timeline, timeline.saves[0].parents[0])).toEqual([
      "chore/lamp",
      "chore/map",
      "chore/wood done",
    ]);
  });

  it("is empty where nothing is kept", async () => {
    expect((await readTimeline(root, types)).saves).toEqual([]);
  });
});
