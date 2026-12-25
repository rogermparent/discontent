// @vitest-environment node
//
// The private copy of a site's history: where it may go, what is sent, and
// what the page says when it doesn't arrive. Folders and a loopback server
// only; nothing leaves this computer.

import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, outputFile, pathExists, readdir, remove, rm } from "fs-extra";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  anyoneCanRead,
  backUp,
  backUpWaiting,
  keepOutsideChanges,
  parseBackupPlace,
  readHistoryState,
  setBackup,
  startBackupWatch,
  startHistory,
  stopBackup,
} from "@discontent/cms/git/keepHistory";

let root: string;
let content: string;
let server: Server | undefined;

const place = (...parts: string[]) => join(root, ...parts);
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const state = async () => (await readHistoryState(content)).backup;

async function save(words: string) {
  await outputFile(join(content, "page.json"), words);
  await keepOutsideChanges(content);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "site-backup-"));
  content = place("content");
  vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  await outputFile(join(content, "page.json"), "one");
  await startHistory(content, { ignore: "/index\n", committer: "Test" });
});

afterEach(async () => {
  server?.close();
  server = undefined;
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe("where a backup may go", () => {
  const parse = (typed: string) => parseBackupPlace(typed, "/srv/site");

  it.each([
    ["/mnt/disk/site", { type: "folder", address: "/mnt/disk/site" }],
    [
      " git@github.com:me/copy.git ",
      {
        type: "host",
        address: "git@github.com:me/copy.git",
        web: "https://github.com/me/copy.git",
      },
    ],
    [
      "ssh://git@host.test:2222/me/copy",
      {
        type: "host",
        address: "ssh://git@host.test:2222/me/copy",
        web: "https://host.test/me/copy",
      },
    ],
    [
      "me@box:copies/site.git",
      { type: "host", address: "me@box:copies/site.git" },
    ],
    [
      "https://host.test/me/copy.git",
      {
        type: "host",
        address: "https://host.test/me/copy.git",
        web: "https://host.test/me/copy.git",
      },
    ],
  ])("takes %s", (typed, expected) => {
    expect(parse(typed)).toEqual(expected);
  });

  it.each([
    "",
    "backup",
    "--upload-pack=touch /tmp/x",
    "ext::sh -c touch% /tmp/x",
    "file:///mnt/disk",
    "http://host.test/me/copy",
    "https://me:secret@host.test/me/copy",
    "https://host.test/",
    "me@-oProxyCommand=x:copy",
    "me@box:-x",
    "/srv/site",
    "/srv/site/copy",
    "/srv",
  ])("refuses %s", (typed) => {
    expect(() => parse(typed)).toThrow();
  });
});

describe("the copy", () => {
  it("is made in a new folder, then sent only what is new", async () => {
    await setBackup(content, place("copy"));
    expect(await state()).toMatchObject({
      address: place("copy"),
      waiting: 0,
      sameDisk: true,
      sentAt: expect.any(Number),
    });
    expect(git(place("copy"), "show", "main:page.json")).toBe("one");

    await save("two");
    expect(await state()).toMatchObject({ waiting: 1 });
    expect(await backUpWaiting(content)).toBe(true);
    expect(git(place("copy"), "show", "main:page.json")).toBe("two");
    expect(await backUpWaiting(content)).toBe(false);

    /* And it is a whole site again from the copy alone. */
    git(root, "clone", "-q", place("copy"), place("again"));
    expect(await readdir(place("again"))).toEqual(
      expect.arrayContaining([".gitignore", "page.json"]),
    );
  });

  it("goes by itself while the site runs", async () => {
    await setBackup(content, place("copy"));
    await save("two");
    const stop = startBackupWatch(() => content, 20);
    try {
      await vi.waitFor(
        () => expect(git(place("copy"), "show", "main:page.json")).toBe("two"),
        { timeout: 5_000 },
      );
    } finally {
      stop();
      /* After whatever a last turn began. */
      await backUp(content);
    }
  });

  it("doesn't make up a disk that isn't connected", async () => {
    await expect(setBackup(content, place("disk", "copy"))).rejects.toThrow(
      "Is the disk connected?",
    );
    expect(await pathExists(place("disk"))).toBe(false);
    expect(await state()).toBeUndefined();

    await setBackup(content, place("copy"));
    await save("two");
    await remove(place("copy"));
    await expect(backUp(content)).rejects.toThrow("Is the disk connected?");
    expect(await pathExists(place("copy"))).toBe(false);
    expect(await state()).toMatchObject({
      waiting: 1,
      problem: expect.stringContaining("disk"),
    });
  });

  it("leaves a folder, or a copy, with other things in it alone", async () => {
    await outputFile(place("photos", "a.jpg"), "a");
    await expect(setBackup(content, place("photos"))).rejects.toThrow(
      "other things in it",
    );
    expect(await readdir(place("photos"))).toEqual(["a.jpg"]);

    await outputFile(place("other", "page.json"), "theirs");
    await startHistory(place("other"), { ignore: "", committer: "Test" });
    await setBackup(place("other"), place("copy"));
    await expect(setBackup(content, place("copy"))).rejects.toThrow(
      "already holds something else",
    );
    expect(git(place("copy"), "show", "main:page.json")).toBe("theirs");
    expect(await state()).toBeUndefined();
  });

  it("keeps the old place when a new one takes no copy, and can stop", async () => {
    await setBackup(content, place("copy"));
    const before = await state();
    await outputFile(place("photos", "a.jpg"), "a");
    await expect(setBackup(content, place("photos"))).rejects.toThrow();
    expect(await state()).toEqual(before);
    await stopBackup(content);
    expect(await state()).toBeUndefined();
    expect(git(place("copy"), "show", "main:page.json")).toBe("one");
  });
});

describe("an address anyone can read", () => {
  /** A repository served as plain files, as a public host would. */
  async function serve(open: boolean): Promise<string> {
    git(root, "clone", "-q", "--bare", content, place("public.git"));
    git(place("public.git"), "update-server-info");
    server = createServer((request, response) => {
      const target = join(
        root,
        new URL(request.url ?? "/", "http://x").pathname,
      );
      if (!open) return void response.writeHead(401).end();
      createReadStream(target)
        .on("error", () => response.writeHead(404).end())
        .pipe(response);
    });
    await new Promise<void>((resolve) =>
      server!.listen(0, "127.0.0.1", resolve),
    );
    const { port } = server.address() as AddressInfo;
    return `http://127.0.0.1:${port}/public.git`;
  }

  it("is told from one that asks who you are", async () => {
    expect(await anyoneCanRead(content, await serve(true))).toBe(true);
    server?.close();
    await remove(place("public.git"));
    expect(await anyoneCanRead(content, await serve(false))).toBe(false);
  });
});
