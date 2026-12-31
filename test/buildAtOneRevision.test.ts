// @vitest-environment node
//
// A build of one state of the content: made again when something a page reads
// was saved while it ran.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { text } from "node:stream/consumers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildAtOneRevision,
  type RunningBuild,
} from "@discontent/cms/content/buildAtOneRevision";
import { saveFiles } from "@discontent/cms/content/saveFiles";
import { notExported } from "../websites/recipe-website/editor/controller/curation/unindexed";

let contentDirectory: string;
const git = (...args: string[]) =>
  spawnSync("git", args, { cwd: contentDirectory, encoding: "utf8" }).stdout;
const head = () => git("rev-parse", "HEAD").trim();
const save = (path: string) =>
  saveFiles({ contentDirectory, message: path }, ({ write }) =>
    write(path, String(Math.random())),
  );

beforeEach(() => {
  contentDirectory = mkdtempSync(join(tmpdir(), "one-revision-"));
  const file = join(contentDirectory, "recipes/data/pie/recipe.json");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "{}");
  git("init", "-q");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@test.local");
  git("config", "commit.gpgsign", "false");
  git("add", ".");
  git("commit", "-q", "-m", "The site");
});
afterEach(() => rmSync(contentDirectory, { recursive: true }));

/** Builds that save `during[n]` as the nth runs, and say so. */
function builds(during: (string | undefined)[]) {
  let started = 0;
  return () => {
    const name = `build ${++started}\n`;
    const path = during[started - 1];
    const all = new PassThrough();
    const work = (async () => {
      all.write(name);
      if (path) await save(path);
      all.end();
    })();
    return Object.assign(work, { all }) as RunningBuild;
  };
}

describe("buildAtOneRevision", () => {
  it("builds once when nothing is saved, and names the commit", async () => {
    const { output, finished } = buildAtOneRevision({
      contentDirectory,
      build: builds([]),
    });
    expect(await text(output)).toBe("build 1\n");
    expect(await finished).toBe(head());
  });

  it("builds again when a save lands meanwhile", async () => {
    const { output, finished } = buildAtOneRevision({
      contentDirectory,
      build: builds(["recipes/data/pie/recipe.json"]),
    });
    expect(await text(output)).toMatch(
      /^build 1\n\nSomething was saved .* building again\.\n\nbuild 2\n$/,
    );
    expect(await finished).toBe(head());
  });

  it("lets a save that no page shows be", async () => {
    const { output, finished } = buildAtOneRevision({
      contentDirectory,
      build: builds(["cooked/one.json"]),
      ignore: notExported,
    });
    const before = head();
    expect(await text(output)).toBe("build 1\n");
    expect(await finished).toBe(before);
    expect(head()).not.toBe(before);
  });

  it("says so when none was left alone", async () => {
    const path = "recipes/data/pie/recipe.json";
    const { output, finished } = buildAtOneRevision({
      contentDirectory,
      build: builds([path, path, path]),
      tries: 2,
    });
    expect(await text(output)).toMatch(
      /build 2\n\nSomething was saved during every try/,
    );
    await expect(finished).rejects.toThrow("changed during every build");
  });

  it("ends the output of a build that fails, and doesn't try again", async () => {
    let started = 0;
    const { output, finished } = buildAtOneRevision({
      contentDirectory,
      build: () => {
        started++;
        const all = new PassThrough();
        all.end("no\n");
        return Object.assign(Promise.reject(new Error("exit 1")), { all });
      },
    });
    expect(await text(output)).toBe("no\n");
    await expect(finished).rejects.toThrow("exit 1");
    expect(started).toBe(1);
  });

  it("builds a plain folder once", async () => {
    rmSync(join(contentDirectory, ".git"), { recursive: true });
    const { finished } = buildAtOneRevision({
      contentDirectory,
      build: builds(["recipes/data/pie/recipe.json"]),
    });
    expect(await finished).toBeNull();
  });
});

describe("what the public site shows nothing of", () => {
  it("is the cook's own files, not the gram bank it is built with", () => {
    expect(notExported("cooked/01.json")).toBe(true);
    expect(notExported("shopping/items/01.json")).toBe(true);
    expect(notExported("conversions/grams.json")).toBe(false);
    expect(notExported("recipes/data/pie/recipe.json")).toBe(false);
    expect(notExported("menus/header/menu.json")).toBe(false);
  });
});
