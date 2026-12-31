// @vitest-environment node
//
// 72c: the cook's photos in the Made it log. What is kept of a picture, and
// that its files come and go with the entry, in the entry's own commit.

import { mkdtemp, readdir, readFile, readJson, rm, writeFile } from "fs-extra";
import { createRequire } from "node:module";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simpleGit, type SimpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import {
  addCooked,
  readCookedLog,
  removeCooked,
  tickCooked,
  untickCooked,
  updateCooked,
} from "../websites/recipe-website/editor/controller/curation/cooked";
import { makeCookedPhoto } from "../websites/recipe-website/editor/controller/curation/cookedPhoto";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import { changesOnlyUnindexed } from "../websites/recipe-website/editor/controller/curation/unindexed";

const require = createRequire(
  join(__dirname, "../websites/recipe-website/editor/package.json"),
);
const sharp = require("sharp") as typeof import("sharp").default;

let contentDirectory: string;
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
vi.mock("@/auth", () => ({
  auth: async () => (signedIn ? { user: { email: signedIn } } : null),
}));
vi.mock("@discontent/cms/fs/getContentDirectory", () => ({
  getContentDirectory: () => contentDirectory,
}));
const { changeCooked, logCooked } =
  await import("../websites/recipe-website/editor/controller/actions/cooked");
const { GET } =
  await import("../websites/recipe-website/editor/src/app/(recipes)/made/photo/[name]/route");

let git: SimpleGit;
let ctx: CurationContext;

/** A phone's photo: held upright, so stored on its side, with where it was. */
const phonePhoto = (width = 2400, height = 1800) =>
  sharp({ create: { width, height, channels: 3, background: "#a33" } })
    .withExif({
      IFD0: { Make: "PhoneMaker" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "42/1 21/1 0/1" },
    })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();

const photos = async () =>
  (
    await readdir(join(contentDirectory, "cooked/photos")).catch(() => [])
  ).sort();
const files = (name: string) => [name.replace(".webp", ".small.webp"), name];
const commits = async () => (await git.log()).total;
const clean = async () => (await git.status()).isClean();

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "cooked-photos-"));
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
  await createRecipe(ctx, { name: "Pie" });
});

afterEach(async () => {
  signedIn = null;
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("makeCookedPhoto", () => {
  it("keeps the picture upright and small, and nothing the phone wrote", async () => {
    const taken = await phonePhoto();
    expect((await sharp(taken).metadata()).exif).toBeDefined();
    expect(taken.includes("PhoneMaker")).toBe(true);
    const { name, full, small } = await makeCookedPhoto(taken);
    expect(name).toMatch(/^[0-9a-z]{26}\.webp$/);
    const kept = await sharp(full).metadata();
    expect(kept).toMatchObject({ format: "webp", width: 1200, height: 1600 });
    expect(await sharp(small).metadata()).toMatchObject({
      width: 320,
      height: 320,
    });
    for (const bytes of [full, small]) {
      const meta = await sharp(bytes).metadata();
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(meta.orientation).toBeUndefined();
      expect(bytes.includes("PhoneMaker")).toBe(false);
    }
  });

  it("says so when it is no picture", async () => {
    await expect(makeCookedPhoto(Buffer.from("<svg"))).rejects.toMatchObject({
      code: "validation",
      message: "That photo can't be read here. Try a JPEG or a PNG.",
    });
  });
});

describe("an entry's photo", () => {
  const day = { recipe: "pie", date: "2026-12-12" };
  const picture = async () => makeCookedPhoto(await phonePhoto(200, 100));

  it("is saved with it, replaced, and removed, a commit each", async () => {
    const first = await picture();
    const before = (await git.revparse(["HEAD"])).trim();
    const start = await commits();
    const { id } = await addCooked(ctx, day, first);
    expect(await commits()).toBe(start + 1);
    expect(await changesOnlyUnindexed(contentDirectory, before, "HEAD")).toBe(
      true,
    );
    expect(await photos()).toEqual(files(first.name));
    expect((await readCookedLog(ctx))[0].photo).toBe(first.name);

    /* A new note leaves it. */
    await updateCooked(ctx, id, { note: "Hotter" });
    expect((await readCookedLog(ctx))[0]).toMatchObject({
      note: "Hotter",
      photo: first.name,
    });

    const second = await picture();
    await updateCooked(ctx, id, {}, second);
    expect(await photos()).toEqual(files(second.name));
    await updateCooked(ctx, id, {}, null);
    expect(await photos()).toEqual([]);
    expect((await readCookedLog(ctx))[0]).toMatchObject({ note: "Hotter" });
    expect((await readCookedLog(ctx))[0].photo).toBeUndefined();

    await updateCooked(ctx, id, {}, first);
    await removeCooked(ctx, id);
    expect(await photos()).toEqual([]);
    expect(await commits()).toBe(start + 6);
    expect(await clean()).toBe(true);
  });

  it("doesn't stop its entry being removed when its files were never here", async () => {
    const entry = await addCooked(ctx, { recipe: "pie", date: "2026-12-12" });
    const file = join(contentDirectory, "cooked", `${entry.id}.json`);
    await writeFile(
      file,
      JSON.stringify({
        ...(await readJson(file)),
        photo: `${entry.id}.webp`,
      }),
    );
    await git.add(".");
    await git.commit("Synced without its photo");
    await removeCooked(ctx, entry.id);
    expect(await readCookedLog(ctx)).toEqual([]);
    expect((await git.status()).isClean()).toBe(true);
  });

  it("goes on the plan's own tick that day, and outlives the untick", async () => {
    const row = { plan: "week", row: "recipe:pie" };
    await tickCooked(ctx, { ...day, ...row });
    const taken = await picture();
    await addCooked(ctx, day, taken);
    expect(await readCookedLog(ctx)).toEqual([
      expect.objectContaining({ ...row, photo: taken.name }),
    ]);
    expect(
      await untickCooked(ctx, {
        plans: ["week"],
        tick: { recipe: "pie", row: "recipe:pie" },
      }),
    ).toEqual({ removed: 0, kept: 1 });
    expect(await photos()).toEqual(files(taken.name));
  });

  it("makes a ticked dish the cook's own once it is added in the log", async () => {
    const tick = { recipe: "pie", row: "recipe:pie" };
    const { id } = await tickCooked(ctx, { ...day, ...tick, plan: "week" });
    expect((await readCookedLog(ctx))[0].ticked).toBe(true);
    await updateCooked(ctx, id, {}, await picture());
    expect((await readCookedLog(ctx))[0].ticked).toBeUndefined();
    await updateCooked(ctx, id, {}, null);
    expect(await untickCooked(ctx, { plans: ["week"], tick })).toEqual({
      removed: 0,
      kept: 1,
    });
  });
});

describe("the page's actions and the picture's address", () => {
  const sent = async () => {
    const data = new FormData();
    data.set(
      "photo",
      new File([new Uint8Array(await phonePhoto(200, 100))], "IMG_1.jpg"),
    );
    return data;
  };
  const ask = (name: string, query = "") =>
    GET(
      Object.assign(
        new Request(`http://localhost/made/photo/${name}${query}`),
        {
          nextUrl: new URL(`http://localhost/made/photo/${name}${query}`),
        },
      ) as never,
      { params: Promise.resolve({ name }) },
    );

  it("takes a photo from the signed-in cook, and shows it to nobody else", async () => {
    const fields = { date: "2026-12-12", note: "" };
    expect(await logCooked("pie", fields, await sent())).toEqual({
      error: "Sign in to log what you made.",
    });
    expect(await photos()).toEqual([]);

    signedIn = "cook@test.local";
    expect(await logCooked("pie", fields, await sent())).toEqual({ ok: true });
    const [{ id, photo }] = await readCookedLog(ctx);
    const whole = await ask(photo!);
    expect(whole.headers.get("content-type")).toBe("image/webp");
    expect(whole.headers.get("cache-control")).toBe("private, no-cache");
    expect(Buffer.from(await whole.arrayBuffer())).toEqual(
      await readFile(join(contentDirectory, "cooked/photos", photo!)),
    );
    const small = await ask(photo!, "?small=1");
    expect(
      (await sharp(Buffer.from(await small.arrayBuffer())).metadata()).width,
    ).toBe(320);

    signedIn = null;
    await expect(ask(photo!)).rejects.toThrow("404");
    signedIn = "cook@test.local";
    await expect(ask("..%2F..%2Fsecret.webp")).rejects.toThrow("404");
    await expect(ask("../plans/week.json")).rejects.toThrow("404");

    expect(await changeCooked("pie", id, fields, null)).toEqual({ ok: true });
    await expect(ask(photo!)).rejects.toThrow("404");
  });

  it("answers in words for a file that is no picture", async () => {
    signedIn = "cook@test.local";
    const data = new FormData();
    data.set("photo", new File(["nope"], "notes.txt"));
    expect(
      await logCooked("pie", { date: "2026-12-12", note: "" }, data),
    ).toEqual({ error: "That photo can't be read here. Try a JPEG or a PNG." });
    expect(await readCookedLog(ctx)).toEqual([]);
  });
});
