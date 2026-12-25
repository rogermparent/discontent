// @vitest-environment node
//
// A type whose records change shape (`ContentTypeConfig.schema`): older ones
// are upgraded wherever they are read and stored when next saved, and one that
// newer code wrote is never saved over. Real engine, a tmpdir with a real git
// repository; the last tests use the recipe site's own type and form.

import {
  mkdtemp,
  outputJson,
  pathExists,
  readFile,
  readJson,
  rm,
  writeFile,
} from "fs-extra";
import { simpleGit } from "simple-git";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { contentVersion } from "@discontent/cms/content/contentVersion";
import { createContent } from "@discontent/cms/content/createContent";
import { deleteContent } from "@discontent/cms/content/deleteContent";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import {
  NewerRecordError,
  RecordUpgradeError,
} from "@discontent/cms/content/errors";
import { readContentFile } from "@discontent/cms/content/readContentFile";
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import type { ContentSchema } from "@discontent/cms/content/schema";
import type { ContentTypeConfig } from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import { upgradeContent } from "@discontent/cms/content/upgradeContent";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { computeIndexVersion } from "@discontent/cms/git/indexStamp";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import type { Recipe } from "recipe-website-common/controller/types";

import { saveRecipe } from "../websites/recipe-website/editor/controller/actions";
import { toErrorObject } from "../websites/recipe-website/editor/controller/curation/errors";
import {
  getRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import { auth } from "./stub_auth.js";
import { resetRedirects } from "./stub_navigation.js";

interface Trip {
  name: string;
  date: number;
  /** Version 3. Version 1 said `place`, version 2 `places: "a, b"`. */
  stops: string[];
  formerSlugs?: string[];
  schemaVersion?: number;
}
type TripKey = [number, string];
type TripConfig = ContentTypeConfig<
  Trip,
  { name: string; stops: string[]; formerSlugs?: string[] },
  TripKey
>;

const schema: ContentSchema = {
  version: 3,
  upgrade: {
    2: ({ place, ...rest }) => ({ ...rest, places: place }),
    3: ({ places, ...rest }) => ({
      ...rest,
      stops: String(places).split(", "),
    }),
  },
};

const trips: TripConfig = {
  contentType: "trips",
  dataDirectory: "trips/data",
  indexDirectory: "trips/index",
  dataFilename: "trip.json",
  buildIndexKey: (slug, { date }) => [date, slug],
  buildIndexValue: ({ name, stops, formerSlugs }) => ({
    name,
    stops,
    ...(formerSlugs ? { formerSlugs } : {}),
  }),
  schema,
  formerSlugs: true,
  referencedBy: [
    {
      config: () => photos as never,
      dataField: "trip",
      indexField: "trip",
    },
  ],
};

interface Photo {
  caption: string;
  trip: string;
}
/** Shows its trip's stops, and has changed shape itself: `title` before. */
const photos: ContentTypeConfig<
  Photo,
  { caption: string; trip: string; stops?: unknown },
  string
> = {
  contentType: "photos",
  dataDirectory: "photos/data",
  indexDirectory: "photos/index",
  dataFilename: "photo.json",
  buildIndexKey: (slug) => slug,
  buildIndexValue: ({ caption, trip }, refs) => ({
    caption,
    trip,
    stops: refs.trip?.values.stops,
  }),
  schema: {
    version: 2,
    upgrade: { 2: ({ title, ...rest }) => ({ ...rest, caption: title }) },
  },
  references: [
    { config: () => trips as never, dataField: "trip", fields: ["stops"] },
  ],
};

let contentDirectory: string;
let previousContentDirectory: string | undefined;
const git = () => simpleGit({ baseDir: contentDirectory });
const fileOf = (path: string) => join(contentDirectory, path);
const tripFile = (slug: string) => fileOf(`trips/data/${slug}/trip.json`);
const commits = async () => (await git().log()).total;
const changedIn = async (revision: string) =>
  (await git().raw(["show", "--name-only", "--format=", revision]))
    .trim()
    .split("\n");
const status = async () => (await git().status()).files.map(({ path }) => path);

/** A file as another version of the site left it, committed. */
async function leave(path: string, data: unknown) {
  await outputJson(fileOf(path), data, { spaces: 2 });
  await git().add(path);
  await git().commit(`Leave ${path}`);
}
const leaveTrip = (slug: string, data: Record<string, unknown>) =>
  leave(`trips/data/${slug}/trip.json`, data);

const listed = async (config: ContentTypeConfig) =>
  (await readContentIndex({ config, contentDirectory, reverse: false }))
    .entries;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "record-schema-"));
  previousContentDirectory = process.env.CONTENT_DIRECTORY;
  process.env.CONTENT_DIRECTORY = contentDirectory;
  await git().init(["-b", "main"]);
  await git().addConfig("user.email", "a@example.com");
  await git().addConfig("user.name", "A");
  await writeFile(
    fileOf(".gitignore"),
    derivedContentPaths([trips, photos, recipeContentConfig]),
  );
  await git().add(".");
  await git().commit("Initial commit");
});

afterEach(async () => {
  vi.restoreAllMocks();
  await closeCachedEnvironments();
  if (previousContentDirectory === undefined) {
    delete process.env.CONTENT_DIRECTORY;
  } else {
    process.env.CONTENT_DIRECTORY = previousContentDirectory;
  }
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("an older record", () => {
  beforeEach(async () => {
    await leaveTrip("rome", { name: "Rome", place: "Rome", date: 1 });
    await leaveTrip("tour", {
      name: "Tour",
      places: "Oslo, Bergen",
      date: 2,
      schemaVersion: 2,
    });
  });

  it("is read in today's shape, by a page and by the lists, and left as it was", async () => {
    const rome = await readContentFile({ config: trips, slug: "rome" });
    expect(rome).toEqual({
      name: "Rome",
      date: 1,
      stops: ["Rome"],
      schemaVersion: 3,
    });
    await rebuildIndex({ config: trips, contentDirectory });
    expect((await listed(trips as never)).map(({ value }) => value)).toEqual([
      { name: "Rome", stops: ["Rome"] },
      { name: "Tour", stops: ["Oslo", "Bergen"] },
    ]);
    expect(await readJson(tripFile("rome"))).toEqual({
      name: "Rome",
      place: "Rome",
      date: 1,
    });
    expect(await status()).toEqual([]);
  });

  it("is stored in today's shape when someone saves it, and only it", async () => {
    await updateContent({
      config: trips,
      slug: "rome",
      currentSlug: "rome",
      currentIndexKey: [1, "rome"],
      /* What a form gives: the fields it knows, and no version. */
      data: { name: "Rome, again", date: 1, stops: ["Rome", "Ostia"] },
      contentDirectory,
    });
    expect(await readJson(tripFile("rome"))).toEqual({
      name: "Rome, again",
      date: 1,
      stops: ["Rome", "Ostia"],
      schemaVersion: 3,
    });
    expect(await changedIn("HEAD")).toEqual(["trips/data/rome/trip.json"]);
    expect((await readJson(tripFile("tour"))).schemaVersion).toBe(2);
  });

  it("keeps a form's version guard: opened before, saved after", async () => {
    const opened = await readContentFile({ config: trips, slug: "rome" });
    const save = (name: string) =>
      updateContent({
        config: trips,
        slug: "rome",
        currentSlug: "rome",
        currentIndexKey: [1, "rome"],
        data: { ...opened, name },
        expectVersion: contentVersion(opened),
        contentDirectory,
      });
    await save("First");
    await expect(save("Second")).rejects.toThrow("changed since it was read");
  });

  it("follows a rename, and lends its fields in today's shape", async () => {
    await leave("photos/data/sunset/photo.json", {
      title: "Sunset",
      trip: "tour",
    });
    for (const config of [trips, photos]) {
      await rebuildIndex({ config: config as never, contentDirectory });
    }
    expect((await listed(photos as never))[0].value).toEqual({
      caption: "Sunset",
      trip: "tour",
      stops: ["Oslo", "Bergen"],
    });
    const tour = await readContentFile({ config: trips, slug: "tour" });
    await updateContent({
      config: trips,
      slug: "fjords",
      currentSlug: "tour",
      currentIndexKey: [2, "tour"],
      data: tour,
      contentDirectory,
    });
    expect(await readJson(fileOf("photos/data/sunset/photo.json"))).toEqual({
      caption: "Sunset",
      trip: "fjords",
      schemaVersion: 2,
    });
    expect((await readJson(tripFile("fjords"))).formerSlugs).toEqual(["tour"]);
    expect(await status()).toEqual([]);
  });

  it("can be upgraded all at once, in one commit", async () => {
    await leaveTrip("new", {
      name: "New",
      date: 3,
      stops: [],
      schemaVersion: 9,
    });
    const before = await commits();
    const options = { config: trips as never, contentDirectory };
    const planned = await upgradeContent({ ...options, dryRun: true });
    expect(planned).toEqual({
      upgraded: ["rome", "tour"],
      newer: ["new"],
      failed: [],
    });
    expect(await status()).toEqual([]);
    expect(await commits()).toBe(before);

    expect(await upgradeContent(options)).toEqual(planned);
    expect(await commits()).toBe(before + 1);
    expect(await changedIn("HEAD")).toEqual([
      "trips/data/rome/trip.json",
      "trips/data/tour/trip.json",
    ]);
    expect(await readJson(tripFile("tour"))).toEqual({
      name: "Tour",
      date: 2,
      stops: ["Oslo", "Bergen"],
      schemaVersion: 3,
    });
    expect((await upgradeContent(options)).upgraded).toEqual([]);
    expect(await commits()).toBe(before + 1);
  });

  it("is kept, and named, when its upgrade step fails", async () => {
    const broken: TripConfig = {
      ...trips,
      schema: {
        version: 3,
        upgrade: {
          ...schema.upgrade,
          2: () => {
            throw new Error("no place");
          },
        },
      },
    };
    const before = await readFile(tripFile("rome"), "utf8");
    const reason = "trips/rome could not be upgraded to version 2: no place";
    await expect(
      readContentFile({ config: broken, slug: "rome" }),
    ).rejects.toThrow(reason);
    await expect(
      updateContent({
        config: broken,
        slug: "rome",
        currentSlug: "rome",
        currentIndexKey: [1, "rome"],
        data: { name: "Lost?", date: 1, stops: [] },
        contentDirectory,
      }),
    ).rejects.toThrow(RecordUpgradeError);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await rebuildIndex({ config: broken, contentDirectory });
    expect(warn).toHaveBeenCalledWith(`${reason}, skipping`);
    expect((await listed(broken as never)).map(({ key }) => key)).toEqual([
      [2, "tour"],
    ]);

    const result = await upgradeContent({
      config: broken as never,
      contentDirectory,
    });
    expect(result.failed).toEqual([{ slug: "rome", error: reason }]);
    /* One failure, and not even the ones that could be are written. */
    expect((await readJson(tripFile("tour"))).schemaVersion).toBe(2);
    expect(await readFile(tripFile("rome"), "utf8")).toBe(before);
  });

  it("says which step is missing", async () => {
    const gap = { ...trips, schema: { version: 4, upgrade: schema.upgrade } };
    await expect(
      readContentFile({ config: gap, slug: "tour" }),
    ).rejects.toThrow("there is no step to version 4");
  });
});

describe("a record newer code wrote", () => {
  const future = {
    name: "Moon",
    date: 5,
    stops: ["Moon"],
    crew: ["Ann"],
    formerSlugs: ["luna"],
    schemaVersion: 4,
  };
  beforeEach(async () => {
    await leaveTrip("moon", future);
    await rebuildIndex({ config: trips, contentDirectory });
  });

  it("still shows", async () => {
    expect(await readContentFile({ config: trips, slug: "moon" })).toEqual(
      future,
    );
    expect(await listed(trips as never)).toHaveLength(1);
  });

  it("is not saved over, renamed, replaced or deleted", async () => {
    const upload = fileOf("uploads/trips/moon/uploads/photo.jpg");
    await outputJson(upload, "a picture");
    await git().add(".");
    await git().commit("A picture");
    const before = await commits();
    const data = { name: "Moon", date: 5, stops: [] };
    const update = (slug: string) =>
      updateContent({
        config: trips,
        slug,
        currentSlug: "moon",
        currentIndexKey: [5, "moon"],
        data,
        uploads: { photo: { clearFile: true, existingFile: "photo.jpg" } },
        contentDirectory,
      });
    const create = (slug: string, more: object) =>
      createContent({ config: trips, slug, data, contentDirectory, ...more });

    await expect(update("moon")).rejects.toThrow(NewerRecordError);
    await expect(update("mars")).rejects.toThrow(NewerRecordError);
    await expect(create("moon", { action: "overwrite" })).rejects.toThrow(
      NewerRecordError,
    );
    /* Taking a slug it used to have would write to it too. */
    await expect(create("luna", { reuseFormerSlug: true })).rejects.toThrow(
      NewerRecordError,
    );
    await expect(
      deleteContent({
        config: trips,
        slug: "moon",
        indexKey: [5, "moon"],
        contentDirectory,
      }),
    ).rejects.toThrow(NewerRecordError);
    /* A copy of it would be a newer record that older code made. */
    await expect(
      createContent({
        config: trips,
        slug: "copy",
        data: { ...future, formerSlugs: undefined } as never,
        contentDirectory,
      }),
    ).rejects.toThrow(NewerRecordError);

    expect(await readJson(tripFile("moon"))).toEqual(future);
    expect(await pathExists(upload)).toBe(true);
    expect(await status()).toEqual([]);
    expect(await commits()).toBe(before);
    expect(await listed(trips as never)).toHaveLength(1);
  });

  it("is refused even by a type that never changed shape", async () => {
    const plain: TripConfig = { ...trips, schema: undefined };
    await expect(
      updateContent({
        config: plain,
        slug: "moon",
        currentSlug: "moon",
        currentIndexKey: [5, "moon"],
        data: { name: "Moon", date: 5, stops: [] },
        contentDirectory,
      }),
    ).rejects.toThrow(NewerRecordError);
  });
});

describe("the index version", () => {
  it("moves with a type's version, so the lists are made again", () => {
    const of = (version?: number) =>
      computeIndexVersion([
        {
          ...trips,
          schema: version ? { version, upgrade: {} } : undefined,
        } as never,
      ]);
    expect(new Set([of(), of(2), of(3)]).size).toBe(3);
    const { schema: _schema, ...without } = trips;
    expect(computeIndexVersion([without as never])).toBe(of());
  });
});

describe("the recipe site", () => {
  const ctx = () => ({ contentDirectory });
  const recipeFile = () => fileOf("recipes/data/stew/recipe.json");
  beforeEach(async () => {
    vi.mocked(auth).mockResolvedValue({ user: { email: "a@example.com" } });
    resetRedirects();
    /* As if `description` had been called `summary` until now. */
    recipeContentConfig.schema = {
      version: 2,
      upgrade: {
        2: ({ summary, ...rest }) => ({ ...rest, description: summary }),
      },
    };
    await leave("recipes/data/stew/recipe.json", {
      name: "Stew",
      date: 1000,
      summary: "A slow one.",
      ingredients: [{ ingredient: "1 lb beef" }],
    });
    await rebuildIndex({ config: recipeContentConfig, contentDirectory });
  });
  afterEach(() => {
    vi.mocked(auth).mockReset();
    delete recipeContentConfig.schema;
  });

  it("edits an older recipe through its form and its tools", async () => {
    const { recipe } = await getRecipe(ctx(), "stew");
    expect(recipe.description).toBe("A slow one.");

    const form = new FormData();
    form.set(BASE_VERSION_FIELD, contentVersion(recipe));
    form.set("name", "Beef stew");
    form.set("slug", "stew");
    form.set("description", recipe.description!);
    form.set("ingredients[0].ingredient", "2 lb beef");
    await saveRecipe(1000, "stew", null, form).catch(() => undefined);
    expect(await readJson(recipeFile())).toMatchObject({
      name: "Beef stew",
      description: "A slow one.",
      schemaVersion: 2,
    });

    await updateRecipe(ctx(), "stew", { description: "Better." });
    const stored = (await readJson(recipeFile())) as Recipe &
      Record<string, unknown>;
    expect(stored.description).toBe("Better.");
    expect(stored.schemaVersion).toBe(2);
    expect(stored).not.toHaveProperty("summary");
  });

  it("tells the tools why a newer recipe can't be changed", async () => {
    await leave("recipes/data/stew/recipe.json", {
      name: "Stew",
      date: 1000,
      schemaVersion: 3,
    });
    const error = await updateRecipe(ctx(), "stew", { name: "Mine" }).catch(
      (thrown: unknown) => thrown,
    );
    expect(toErrorObject(error).error).toMatchObject({
      slug: "stew",
      message: expect.stringContaining("newer version of this site"),
    });
    expect((await readJson(recipeFile())).name).toBe("Stew");
  });
});
