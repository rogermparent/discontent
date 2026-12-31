// @vitest-environment node
//
// Drafts (`content/drafts.ts`): an item saved as one is in no list, page, tag,
// count or aggregate until it is published. Each case saves through the engine
// with a draft in it, and compares every list with those of a twin site that
// never had the draft, wherever the site keeps its lists and records.

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
  catchUpIndexes,
  noteFullRebuild,
} from "@discontent/cms/content/catchUpIndexes";
import { createContent } from "@discontent/cms/content/createContent";
import { deleteContent } from "@discontent/cms/content/deleteContent";
import {
  indexKeyOf,
  isDraftUpload,
  publishedOnly,
} from "@discontent/cms/content/drafts";
import { readContentFromFilesystem } from "@discontent/cms/content/filesystem";
import { formerSlugOwner } from "@discontent/cms/content/formerSlugOwner";
import { formerSlugsOf } from "@discontent/cms/content/formerSlugs";
import { publishContent } from "@discontent/cms/content/publishContent";
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import { borrowed } from "@discontent/cms/content/references";
import type {
  AnyContentTypeConfig,
  ContentTypeConfig,
} from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import { computeIndexVersion } from "@discontent/cms/git/indexStamp";
import { typeSpaces } from "@discontent/cms/lmdb/contentStamp";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { readAllIds } from "@discontent/cms/pagination/readAllIds";
import type { PaginationIndexConfig } from "@discontent/cms/pagination/types";
import { setIndexStore, indexesOf } from "@discontent/cms/store/indexes";
import { memoryIndex } from "@discontent/cms/store/memoryIndex";
import { setRecordStore } from "@discontent/cms/store/records";
import { keepInSqlite } from "@discontent/cms/store/sqlite";

/* --- A small site: songs, and reviews that show the song's title. --------- */

interface Song {
  title: string;
  date?: number;
  tags?: string[];
  draft?: boolean;
  formerSlugs?: string[];
}
type SongRow = Pick<Song, "title" | "tags" | "formerSlugs">;
interface Review {
  text: string;
  date: number;
  song: string;
  draft?: boolean;
}
type ReviewRow = { song: string; songTitle?: string };
type SlugKey = [number, string];

const byDate: PaginationIndexConfig<SongRow, SlugKey, { slug: string }> = {
  name: "by-date",
  perPage: 2,
  version: "1",
  key: ({ key: [date], id }) => [date, id],
  project: ({ id, value }) => ({ slug: id, title: value.title }),
};

const songs: ContentTypeConfig<Song, SongRow, SlugKey> = {
  contentType: "songs",
  dataDirectory: "songs/data",
  indexDirectory: "songs/index",
  dataFilename: "song.json",
  uploadsDirectory: "uploads/song",
  buildIndexValue: ({ title, tags, formerSlugs }) => ({
    title,
    tags,
    formerSlugs,
  }),
  buildIndexKey: (slug, { date }) => [date as number, slug],
  paginationIndexes: [byDate],
  taxonomies: [
    { name: "tag", field: "tags", version: "1", project: byDate.project },
  ],
  formerSlugs: true,
  drafts: true,
  referencedBy: [{ config: () => reviews, indexField: "song" }],
};
const reviews: ContentTypeConfig<Review, ReviewRow, SlugKey> = {
  contentType: "reviews",
  dataDirectory: "reviews/data",
  indexDirectory: "reviews/index",
  dataFilename: "review.json",
  buildIndexValue: ({ song }, refs) => ({
    song,
    songTitle: borrowed<Song>(refs, "song")?.title,
  }),
  buildIndexKey: (slug, { date }) => [date, slug],
  references: [
    { dataField: "song", config: () => songs, fields: ["title"] },
  ] as ContentTypeConfig["references"],
  drafts: true,
};
const types: AnyContentTypeConfig[] = [songs, reviews];

/* --- Saving, and all that anybody could be shown. ------------------------- */

const author = { name: "Ann", email: "ann@test.local" };
const root = mkdtempSync(join(tmpdir(), "drafts-"));
let places = 0;
function git(cwd: string, ...args: string[]): string {
  const { status, stdout, stderr } = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
  });
  if (status !== 0) throw new Error(`git ${args.join(" ")}: ${stderr}`);
  return stdout.trim();
}
function place(): string {
  const directory = mkdtempSync(join(root, `${++places}-`));
  git(directory, "init", "-q", "-b", "main");
  git(directory, "config", "user.name", author.name);
  git(directory, "config", "user.email", author.email);
  git(directory, "config", "commit.gpgsign", "false");
  return directory;
}

const read = <T>(directory: string, config: AnyContentTypeConfig, at: string) =>
  readContentFromFilesystem<T>(config, at, directory);

function site(contentDirectory: string) {
  const shared = { contentDirectory, author };
  return {
    contentDirectory,
    add: (slug: string, data: Song) =>
      createContent({ ...shared, config: songs, slug, data }),
    review: (slug: string, data: Review) =>
      createContent({ ...shared, config: reviews, slug, data }),
    async change(slug: string, change: Partial<Song>, to = slug) {
      const stored = await read<Song>(contentDirectory, songs, slug);
      return updateContent({
        ...shared,
        config: songs,
        slug: to,
        currentSlug: slug,
        /* What a form knows: the date and the slug, not that it is a draft. */
        currentIndexKey: [stored.date as number, slug],
        data: { ...stored, ...change },
      });
    },
    publish: (slug: string) =>
      publishContent({ ...shared, config: songs, slug }),
    remove: (slug: string, date: number) =>
      deleteContent({ ...shared, config: songs, slug, indexKey: [date, slug] }),
    drafts: async (config: AnyContentTypeConfig = songs) =>
      (
        await readContentIndex({ config, contentDirectory, drafts: true })
      ).entries.map(({ key }) => (key as SlugKey)[1]),
  };
}

/** Every entry of every list, page, tag and count, but the drafts' own rows. */
async function shown(contentDirectory: string): Promise<string[]> {
  const index = indexesOf(contentDirectory);
  const lines: string[] = [];
  for (const space of types.flatMap(typeSpaces)) {
    for (const { key, value } of await index.range(space, { start: false })) {
      const text = JSON.stringify(value, (name, entry) =>
        name === "updatedAt" ? undefined : entry,
      );
      lines.push(`${space} ${JSON.stringify(key)} ${text}`);
    }
  }
  return lines;
}

const kept: [string, () => void][] = [
  ["LMDB and git", () => {}],
  ["memory and git", () => setIndexStore(() => memoryIndex())],
  ["SQLite", keepInSqlite],
];
function filesAndLmdb() {
  setIndexStore();
  setRecordStore();
}
afterEach(filesAndLmdb);
afterAll(async () => {
  await closeCachedEnvironments();
  rmSync(root, { recursive: true });
});

const airs: [string, Song][] = [
  ["air", { title: "Air", date: 1, tags: ["calm"] }],
  ["bolero", { title: "Bolero", date: 2, tags: ["loud", "calm"] }],
  ["canon", { title: "Canon", date: 3 }],
];
/** Between two published ones, with a tag of its own and one they have. */
const dirge: Song = { title: "Dirge", date: 2.5, tags: ["calm", "sad"] };

describe.each(kept)("drafts, kept in %s", (_, keep) => {
  async function twins() {
    keep();
    const [withDraft, without] = [site(place()), site(place())];
    for (const { add } of [withDraft, without]) {
      for (const [slug, data] of airs) await add(slug, data);
    }
    return { withDraft, without };
  }

  it("shows no trace of one until it is published", async () => {
    const { withDraft, without } = await twins();
    const { contentDirectory } = withDraft;
    const never = await shown(without.contentDirectory);
    expect(never.length).toBeGreaterThan(12);

    const saved = await withDraft.add("dirge", { ...dirge, draft: true });
    expect(await shown(contentDirectory)).toEqual(never);
    expect(saved.pagination.flatMap(({ dirtyPages }) => dirtyPages)).toEqual(
      [],
    );
    expect(saved.aggregates.some(({ changed }) => changed)).toBe(false);
    await withDraft.change("dirge", { title: "Dirge in D", date: 9 });
    await withDraft.change("dirge", {}, "dirge-in-d");
    expect(await shown(contentDirectory)).toEqual(never);

    /* Only for who asks for it, and by the key a published one has. */
    expect(
      await readContentIndex({ config: songs, contentDirectory, drafts: true }),
    ).toEqual({
      entries: [
        {
          key: [9, "dirge-in-d"],
          value: expect.objectContaining({ title: "Dirge in D" }),
        },
      ],
      total: 1,
      more: false,
    });

    await withDraft.publish("dirge-in-d");
    await without.add("dirge", { ...dirge, title: "Dirge in D", date: 9 });
    await without.change("dirge", {}, "dirge-in-d");
    expect(await withDraft.drafts()).toEqual([]);
    expect(await shown(contentDirectory)).toEqual(
      await shown(without.contentDirectory),
    );
    expect(await read(contentDirectory, songs, "dirge-in-d")).toEqual({
      ...dirge,
      title: "Dirge in D",
      date: 9,
      formerSlugs: ["dirge"],
    });
  }, 30_000);

  it("takes a published one back, from every list it was in", async () => {
    const { withDraft, without } = await twins();
    const never = await shown(without.contentDirectory);

    await withDraft.add("dirge", dirge);
    expect(await shown(withDraft.contentDirectory)).not.toEqual(never);
    await withDraft.change("dirge", { draft: true });
    expect(await shown(withDraft.contentDirectory)).toEqual(never);
    expect(await withDraft.drafts()).toEqual(["dirge"]);

    await withDraft.remove("dirge", 2.5);
    expect(await withDraft.drafts()).toEqual([]);
    expect(await shown(withDraft.contentDirectory)).toEqual(never);
  }, 30_000);

  it("leaves them out of lists made again from the files", async () => {
    const { withDraft, without } = await twins();
    const { contentDirectory } = withDraft;
    await withDraft.add("dirge", { ...dirge, draft: true });
    await withDraft.add("undated", { title: "Undated", draft: true });
    for (const config of types)
      await rebuildIndex({ config, contentDirectory });
    await rebuildIndex({ config: songs, ...without });

    expect(await shown(contentDirectory)).toEqual(
      await shown(without.contentDirectory),
    );
    expect((await withDraft.drafts()).sort()).toEqual(["dirge", "undated"]);
    expect(
      await readAllIds({
        config: songs,
        paginationConfig: byDate,
        contentDirectory,
      }),
    ).toEqual(["air", "bolero", "canon"]);

    /* A date and an audience at once: no row stays behind in the drafts. */
    await withDraft.change("undated", { date: 4, draft: undefined });
    expect(await withDraft.drafts()).toEqual(["dirge"]);
  }, 30_000);

  it("lends nothing to what refers to it until it is published", async () => {
    const { withDraft: here } = await twins();
    const { contentDirectory } = here;
    const titles = async (drafts = false) =>
      (
        await readContentIndex({ config: reviews, contentDirectory, drafts })
      ).entries.map(({ value }) => value);

    await here.add("dirge", { ...dirge, draft: true });
    await here.review("so-sad", { text: "Sad.", date: 1, song: "dirge" });
    expect(await titles()).toEqual([{ song: "dirge" }]);
    await here.change("dirge", { title: "Dirge in D" });
    await here.change("dirge", {}, "dirge-in-d");
    expect(await titles()).toEqual([{ song: "dirge-in-d" }]);

    const { dependents } = await here.publish("dirge-in-d");
    expect(dependents.flatMap(({ updatedSlugs }) => updatedSlugs)).toEqual([
      "so-sad",
    ]);
    expect(await titles()).toEqual([
      { song: "dirge-in-d", songTitle: "Dirge in D" },
    ]);
    await here.change("dirge-in-d", { draft: true });
    expect(await titles()).toEqual([{ song: "dirge-in-d" }]);

    /* And a draft follows what it refers to, unseen. */
    await here.review("so-calm", {
      text: "Calm.",
      date: 2,
      song: "air",
      draft: true,
    });
    await here.change("air", { title: "Air on a string" }, "air-on-a-string");
    expect(await titles(true)).toEqual([
      { song: "air-on-a-string", songTitle: "Air on a string" },
    ]);
    expect(await titles()).toEqual([{ song: "dirge-in-d" }]);
  }, 30_000);
});

describe("drafts", () => {
  it("are found in files that changed under the lists", async () => {
    const here = site(place());
    const { contentDirectory } = here;
    const version = computeIndexVersion(types);
    for (const [slug, data] of airs) await here.add(slug, data);
    await here.add("dirge", { ...dirge, draft: true });
    for (const config of types)
      await rebuildIndex({ config, contentDirectory });
    await noteFullRebuild({ types, contentDirectory, version });

    const said = await shown(contentDirectory);
    const elsewhere = `${place()}/clone`;
    git(root, "clone", "-q", contentDirectory, elsewhere);
    git(elsewhere, "config", "user.name", author.name);
    git(elsewhere, "config", "user.email", author.email);
    const there = site(elsewhere);
    await there.change("dirge", { draft: undefined });
    await there.change("canon", { draft: true });
    git(contentDirectory, "pull", "-q", "--no-rebase", elsewhere, "main");

    expect(await shown(contentDirectory)).toEqual(said);
    const result = await catchUpIndexes({
      types,
      contentDirectory,
      version,
    });
    expect(result).toEqual({
      caughtUp: true,
      changed: { songs: ["canon", "dirge"] },
    });
    expect(await here.drafts()).toEqual(["canon"]);
    const caught = await shown(contentDirectory);
    for (const config of types)
      await rebuildIndex({ config, contentDirectory });
    expect(await shown(contentDirectory)).toEqual(caught);
  }, 30_000);

  it("give away none of the addresses they left", async () => {
    const here = site(place());
    const { contentDirectory } = here;
    await here.add("dirge", dirge);
    await here.change("dirge", {}, "dirge-in-d");
    const owner = () => formerSlugOwner(songs, "dirge", contentDirectory);
    expect(await owner()).toBe("dirge-in-d");
    await here.change("dirge-in-d", { draft: true });
    expect(await owner()).toBeUndefined();
    await here.publish("dirge-in-d");
    expect(await owner()).toBe("dirge-in-d");
    expect(
      formerSlugsOf(await read(contentDirectory, songs, "dirge-in-d")),
    ).toEqual(["dirge"]);
  });

  it("read as missing to a page anyone can open", () => {
    expect(publishedOnly(songs, dirge)).toBe(dirge);
    expect(() => publishedOnly(songs, { ...dirge, draft: true })).toThrow(
      expect.objectContaining({ code: "ENOENT" }),
    );
  });

  it("keep their uploads to themselves", async () => {
    const here = site(place());
    const { contentDirectory } = here;
    await here.add("air", airs[0][1]);
    await here.add("dirge", { ...dirge, draft: true });
    const hidden = (path: string) =>
      isDraftUpload(types, path, contentDirectory);
    expect(await hidden("uploads/song/dirge/uploads/cover.png")).toBe(true);
    expect(await hidden("uploads/song/air/uploads/cover.png")).toBe(false);
    expect(await hidden("uploads/song/gone/uploads/cover.png")).toBe(false);
    expect(await hidden("uploads/logo.png")).toBe(false);
  });

  it("are only for a type that has them", async () => {
    const { drafts: _drafts, ...plain } = songs;
    const data = { ...dirge, draft: true };
    expect(indexKeyOf(plain, "dirge", data)).toEqual([2.5, "dirge"]);
    expect(publishedOnly(plain, data)).toBe(data);
    /* And saying so makes a site's lists again, once. */
    expect(computeIndexVersion([plain as AnyContentTypeConfig])).not.toBe(
      computeIndexVersion([songs]),
    );
  });

  it("publishing what is published saves nothing", async () => {
    const here = site(place());
    await here.add("air", airs[0][1]);
    const head = () => git(here.contentDirectory, "rev-parse", "HEAD");
    const before = await head();
    const { pagination, aggregates } = await here.publish("air");
    expect({ pagination, aggregates }).toEqual({
      pagination: [],
      aggregates: [],
    });
    expect(await head()).toBe(before);
    await expect(here.publish("nothing")).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});
