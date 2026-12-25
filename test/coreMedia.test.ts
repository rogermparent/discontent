// @vitest-environment node
//
// Media in the flexible core (`packages/cms/store`, a proof): one set of
// tests on plain git, git-annex and a folder outside the content; then what
// only git-annex does, on real repositories. The annex half is skipped where
// git-annex is not installed (CI).

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { copyContent } from "@discontent/cms/store/copyContent";
import {
  MEDIA_COLLECTION,
  folderMedia,
} from "@discontent/cms/store/folderMedia";
import { gitContent } from "@discontent/cms/store/gitContent";
import { sqliteContent } from "@discontent/cms/store/sqliteContent";
import { treeMedia } from "@discontent/cms/store/treeMedia";
import type {
  CollectionLayout,
  ContentStore,
  MediaRef,
  MediaStore,
} from "@discontent/cms/store/types";
import { NOTES, git, initRepository } from "./support/coreStores";

const hasAnnex = spawnSync("git", ["annex", "version"]).status === 0;
const layouts: CollectionLayout[] = [
  NOTES,
  {
    collection: MEDIA_COLLECTION,
    directory: "media/data",
    filename: "files.json",
    media: "media/uploads",
  },
];
const PHOTO: MediaRef = { collection: "notes", id: "one", name: "photo.jpg" };
const VIDEO: MediaRef = { collection: "notes", id: "one", name: "clip.mp4" };
const VIDEO_PATH = "uploads/notes/one/uploads/clip.mp4";

const scratch: string[] = [];
function folder(): string {
  const directory = mkdtempSync(join(tmpdir(), "core-media-"));
  scratch.push(directory);
  return directory;
}
afterAll(() => {
  for (const directory of scratch) {
    /* git-annex makes its own copies read-only. */
    spawnSync("chmod", ["-R", "u+w", directory]);
    rmSync(directory, { recursive: true, force: true });
  }
});

/** A repository whose rule sends anything over 10 kB to git-annex. */
function annexed(name: string, copies = 2): string {
  const directory = folder();
  initRepository(directory);
  git(directory, "annex", "init", "-q", name);
  writeFileSync(
    join(directory, ".gitattributes"),
    "* annex.largefiles=(largerthan=10kb)\n",
  );
  git(directory, "add", ".gitattributes");
  git(directory, "commit", "-q", "-m", "Large files go to git-annex");
  git(directory, "annex", "numcopies", "-q", String(copies));
  return directory;
}

type Pair = { directory: string; content: ContentStore; media: MediaStore };
const kinds: Record<string, () => Pair> = {
  "plain git": () => {
    const directory = folder();
    initRepository(directory);
    return {
      directory,
      content: gitContent({ directory, layouts }),
      media: treeMedia({ directory, layouts }),
    };
  },
  "a folder outside, records in SQLite": () => {
    const directory = folder();
    const content = sqliteContent({ file: join(directory, "content.sqlite") });
    return {
      directory,
      content,
      media: folderMedia({ directory: join(directory, "media"), content }),
    };
  },
};
if (hasAnnex) {
  kinds["git-annex"] = () => {
    const directory = annexed("desk");
    return {
      directory,
      content: gitContent({ directory, layouts }),
      media: treeMedia({ directory, layouts, annex: true }),
    };
  };
}

const photo = randomBytes(2_000);
const video = randomBytes(64 * 1024);

describe.each(Object.keys(kinds))("media: %s", (kind) => {
  async function withFiles() {
    const pair = kinds[kind]();
    await pair.content.transact({ message: "One, with files" }, async (tx) => {
      await tx.put("notes", "one", { title: "One", image: PHOTO.name });
      await pair.media.put(tx, PHOTO, photo);
      await pair.media.put(tx, VIDEO, video);
    });
    return pair;
  }

  it("keeps a file with its record, through a rename", async () => {
    const { content, media } = await withFiles();
    expect(Buffer.from((await media.read(PHOTO))!)).toEqual(photo);
    expect(Buffer.from((await media.read(VIDEO))!)).toEqual(video);
    expect(await media.state(VIDEO)).toBe("here");
    await content.transact({ message: "Rename" }, async (tx) => {
      await tx.move("notes", "one", "first");
      await media.move(tx, "notes", "one", "first");
    });
    const moved = { ...VIDEO, id: "first" };
    expect(Buffer.from((await media.read(moved))!)).toEqual(video);
    expect(await media.state(VIDEO)).toBe("missing");
    await content.close();
  }, 30_000);

  it("takes a file back with the write that failed", async () => {
    const { content, media } = await withFiles();
    const revision = await content.revision();
    await expect(
      content.transact({ message: "Fails" }, async (tx) => {
        await media.put(tx, PHOTO, randomBytes(10));
        await media.put(tx, { ...PHOTO, name: "new.jpg" }, photo);
        await media.remove(tx, VIDEO);
        throw new Error("no");
      }),
    ).rejects.toThrow("no");
    expect(await content.revision()).toBe(revision);
    expect(Buffer.from((await media.read(PHOTO))!)).toEqual(photo);
    expect(Buffer.from((await media.read(VIDEO))!)).toEqual(video);
    expect(await media.state({ ...PHOTO, name: "new.jpg" })).toBe("missing");
    await content.close();
  }, 30_000);

  it("refuses a name that leaves the record's folder", async () => {
    if (kind === "a folder outside, records in SQLite") return;
    const { content, media } = await withFiles();
    for (const name of ["../x.jpg", "a/b.jpg", "", ".hidden"]) {
      await expect(
        content.transact({ message: "Bad name" }, (tx) =>
          media.put(tx, { ...PHOTO, name }, photo),
        ),
      ).rejects.toThrow("Not a file name");
    }
  }, 30_000);
});

/** The index names the same thing HEAD does: nothing is left half staged. */
function stagedPointer(directory: string, path: string): boolean {
  const staged = git(directory, "ls-files", "-s", "--", path).split(/\s/)[1];
  return staged === git(directory, "rev-parse", `HEAD:${path}`).trim();
}

describe.skipIf(!hasAnnex)("git-annex", () => {
  /** The desk and a second machine that cloned it. */
  async function twoMachines() {
    const desk = annexed("desk");
    const content = gitContent({ directory: desk, layouts });
    const media = treeMedia({ directory: desk, layouts, annex: true });
    await content.transact({ message: "One" }, async (tx) => {
      await tx.put("notes", "one", { title: "One" });
      await media.put(tx, PHOTO, photo);
      await media.put(tx, VIDEO, video);
    });
    const laptop = folder();
    git(laptop, "clone", "-q", desk, ".");
    git(laptop, "config", "user.name", "Test Curator");
    git(laptop, "config", "user.email", "curator@test.local");
    git(laptop, "annex", "init", "-q", "laptop");
    return {
      desk,
      laptop,
      media,
      there: treeMedia({ directory: laptop, layouts, annex: true }),
      thereContent: gitContent({ directory: laptop, layouts }),
    };
  }

  it("keeps the large file out of git and the small one in it", async () => {
    const { desk } = await twoMachines();
    expect(git(desk, "show", `HEAD:${VIDEO_PATH}`)).toMatch(
      /^\/annex\/objects\//,
    );
    const size = Number(
      git(desk, "cat-file", "-s", "HEAD:uploads/notes/one/uploads/photo.jpg"),
    );
    expect(size).toBe(photo.length);
    expect(stagedPointer(desk, VIDEO_PATH)).toBe(true);
  }, 60_000);

  it("says a clone's large file is elsewhere, then fetches it", async () => {
    const { there } = await twoMachines();
    expect(await there.state(PHOTO)).toBe("here");
    expect(await there.state(VIDEO)).toBe("elsewhere");
    expect(await there.read(VIDEO)).toBeUndefined();
    await there.fetch(VIDEO);
    expect(await there.state(VIDEO)).toBe("here");
    expect(Buffer.from((await there.read(VIDEO))!)).toEqual(video);
  }, 60_000);

  it("will not let the only proven copy go", async () => {
    const { desk, laptop, media, there } = await twoMachines();
    await expect(media.release(VIDEO)).rejects.toThrow();
    expect(await media.state(VIDEO)).toBe("here");

    /* A folder on another drive, as a third place that holds copies. */
    const drive = folder();
    git(
      desk,
      "annex",
      "initremote",
      "drive",
      "type=directory",
      `directory=${drive}`,
      "encryption=none",
    );
    git(desk, "annex", "copy", "-q", "--to", "drive", VIDEO_PATH);
    await expect(media.release(VIDEO)).rejects.toThrow();
    await there.fetch(VIDEO);
    git(laptop, "annex", "sync", "-q", "--no-content", "origin");
    git(desk, "remote", "add", "laptop", laptop);
    git(desk, "fetch", "-q", "laptop");
    await media.release(VIDEO);
    expect(await media.state(VIDEO)).toBe("elsewhere");
    await media.fetch(VIDEO);
    expect(Buffer.from((await media.read(VIDEO))!)).toEqual(video);
  }, 60_000);

  it("saves a record on a machine that has only the pointer", async () => {
    const { laptop, there, thereContent } = await twoMachines();
    await thereContent.transact({ message: "Edit the text" }, (tx) =>
      tx.put("notes", "one", { title: "Edited on the laptop" }),
    );
    await thereContent.transact({ message: "Rename it" }, (tx) =>
      tx.move("notes", "one", "first"),
    );
    expect(stagedPointer(laptop, VIDEO_PATH.replace("/one/", "/first/"))).toBe(
      true,
    );
    const moved = { ...VIDEO, id: "first" };
    expect(await there.state(moved)).toBe("elsewhere");
    await there.fetch(moved);
    expect(Buffer.from((await there.read(moved))!)).toEqual(video);
  }, 60_000);

  it("does not call a plain git host a copy", async () => {
    const { desk, media } = await twoMachines();
    const host = folder();
    git(host, "init", "-q", "--bare", "-b", "main");
    git(desk, "remote", "add", "host", host);
    git(desk, "push", "-q", "host", "main", "git-annex");
    const clone = folder();
    git(clone, "clone", "-q", host, ".");
    git(clone, "annex", "init", "-q", "someone else");
    const seen = treeMedia({ directory: clone, layouts, annex: true });
    /* It learns who has the file, and that it cannot get it from the host. */
    expect(await seen.state(VIDEO)).toBe("elsewhere");
    await expect(seen.fetch(VIDEO)).rejects.toThrow();
    await expect(media.release(VIDEO)).rejects.toThrow();
  }, 60_000);

  it("moves out of git-annex and back with the records", async () => {
    const { desk, media } = await twoMachines();
    const outside = folder();
    const database = sqliteContent({ file: join(outside, "c.sqlite") });
    const files = folderMedia({
      directory: join(outside, "media"),
      content: database,
    });
    const refs = [PHOTO, VIDEO];
    await copyContent({
      from: gitContent({ directory: desk, layouts }),
      to: database,
      collections: ["notes"],
      media: { from: media, to: files, refs },
    });
    expect(Buffer.from((await files.read(VIDEO))!)).toEqual(video);
    const back = annexed("back");
    await copyContent({
      from: database,
      to: gitContent({ directory: back, layouts }),
      collections: ["notes"],
      media: {
        from: files,
        to: treeMedia({ directory: back, layouts, annex: true }),
        refs,
      },
    });
    for (const path of ["notes/data", "uploads"]) {
      expect(git(back, "ls-tree", "-r", `HEAD:${path}`)).toBe(
        git(desk, "ls-tree", "-r", `HEAD:${path}`),
      );
    }
    await database.close();
  }, 60_000);
});
