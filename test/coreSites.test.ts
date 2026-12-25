// @vitest-environment node
//
// Every site in this repository on the same small core (`packages/cms/store`,
// a proof), with the content types they declare today, on files with git and
// on a database; and the recipe site's records that are in no list.

import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import type { AnyContentTypeConfig } from "@discontent/cms/content/types";
import {
  createCore,
  layoutsOf,
  type Core,
  type PlainRecords,
} from "@discontent/cms/store/core";
import { pageContentConfig } from "@discontent/pages-collection/controller/pageContentConfig";
import { projectContentConfig } from "@discontent/projects-collection/controller/projectContentConfig";
import { bookmarkConfig } from "../packages/cms/demo/lib/bookmarks";
import { noteConfig } from "../packages/cms/demo/lib/notes";
import { resumeContentConfig } from "../websites/resume-builder/src/controller/resumeContentConfig";
import {
  git,
  initRepository,
  openContent,
  openIndex,
  type ContentKind,
  type IndexKind,
} from "./support/coreStores";
import { recipe, recipeTypes } from "./support/recipeHistory";

const scratch: string[] = [];
const opened: Core[] = [];
async function coreFor(
  configs: AnyContentTypeConfig[],
  contentKind: ContentKind,
  indexKind: IndexKind,
  records: PlainRecords[] = [],
) {
  const directory = mkdtempSync(join(tmpdir(), "core-sites-"));
  scratch.push(directory);
  initRepository(directory);
  const types = configs.map((config) => ({ config }));
  const layouts = layoutsOf(types, records);
  const core = createCore({
    types,
    records,
    content: await openContent(contentKind, directory, layouts),
    index: await openIndex(indexKind, directory),
  });
  opened.push(core);
  return { core, directory };
}
afterAll(async () => {
  for (const { content, index } of opened) {
    await content.close();
    await index.close();
  }
  await closeCachedEnvironments();
  for (const directory of scratch) rmSync(directory, { recursive: true });
});

const pairs: [ContentKind, IndexKind][] = [
  ["git", "lmdb"],
  ["sqlite", "sqlite"],
];

describe.each(pairs)("on %s with %s", (contentKind, indexKind) => {
  it("runs the portfolio's projects and pages", async () => {
    const { core } = await coreFor(
      [projectContentConfig, pageContentConfig],
      contentKind,
      indexKind,
    );
    for (let i = 0; i < 3; i++) {
      await core.create("projects", `project-${i}`, {
        name: `Project ${i}`,
        date: 1000 + i,
        tags: ["web", i === 1 ? "print" : "web"],
        summary: "A thing that was made",
      });
    }
    await core.create("pages", "about", {
      name: "About",
      content: "Hello",
      date: 1,
    });
    const { entries, total } = await core.list("projects", { limit: 2 });
    expect(total).toBe(3);
    expect(entries.map(({ key }) => key)).toEqual([
      [1002, "project-2"],
      [1001, "project-1"],
    ]);
    const [tags] = projectContentConfig.taxonomies!;
    expect(await core.aggregate("projects", `${tags.name}s`)).toEqual([
      { slug: "print", label: "print", count: 1 },
      { slug: "web", label: "web", count: 3 },
    ]);
  });

  it("runs the résumé builder", async () => {
    const { core } = await coreFor(
      [resumeContentConfig],
      contentKind,
      indexKind,
    );
    const name = resumeContentConfig.contentType;
    await core.create(name, "acme-engineer", {
      company: "Acme",
      job: "Engineer",
      date: 5,
    });
    await core.update(
      name,
      "acme-engineer",
      { company: "Acme", job: "Lead", date: 5 },
      { slug: "acme-lead" },
    );
    expect((await core.list(name)).entries.map(({ key }) => key)).toEqual([
      [5, "acme-lead"],
    ]);
    expect(await core.content.history(name, "acme-lead")).toHaveLength(1);
  });

  it("runs the demo, where a bookmark borrows its note's title", async () => {
    const { core } = await coreFor(
      [noteConfig, bookmarkConfig],
      contentKind,
      indexKind,
    );
    await core.create("notes", "first", {
      title: "First",
      content: "",
      date: 1,
    });
    await core.create("bookmarks", "mark", {
      note: "first",
      title: "Mark",
      date: 2,
    });
    const result = await core.update("notes", "first", {
      title: "A better title",
      content: "",
      date: 1,
    });
    expect(result.types.bookmarks.updated).toEqual(["mark"]);
    const [{ value }] = (await core.list("bookmarks")).entries;
    expect(JSON.stringify(value)).toContain("A better title");
  });

  it("keeps the recipe site's records that are in no list", async () => {
    const records: PlainRecords[] = [
      {
        collection: "cooked",
        directory: "cooked",
        follows: { recipes: "recipe" },
      },
      { collection: "shopping", directory: "shopping/items" },
      { collection: "menus", directory: "menus", filename: "menu.json" },
    ];
    const { core, directory } = await coreFor(
      recipeTypes,
      contentKind,
      indexKind,
      records,
    );
    await core.create("recipes", "soup", { ...recipe(1), name: "Soup" });
    const entry = { recipe: "soup", name: "Soup", date: "2026-12-24" };
    const id = "01jfz3v8m0000000000000000a";
    const logged = await core.write({ message: "Made it" }, async ({ tx }) => {
      await tx.put("cooked", id, entry);
      await tx.put("shopping", id, { name: "Leeks" });
      await tx.put("menus", "header", { items: [] });
    });
    /* Three records in one write, and no list was touched for them. */
    expect(logged).toMatchObject({ mode: "changes", read: 0, types: {} });

    await core.update(
      "recipes",
      "soup",
      (await core.read("recipes", "soup"))!,
      { slug: "leek-soup" },
    );
    expect(await core.content.read("cooked", id)).toEqual({
      ...entry,
      recipe: "leek-soup",
    });
    if (contentKind !== "git") return;
    /* In the file the site reads today, as it writes it, in the same commit. */
    expect(
      JSON.parse(readFileSync(join(directory, `cooked/${id}.json`), "utf8")),
    ).toEqual({ ...entry, recipe: "leek-soup" });
    expect(existsSync(join(directory, "menus/header/menu.json"))).toBe(true);
    expect(git(directory, "rev-list", "--count", "HEAD").trim()).toBe("3");
    expect(
      git(directory, "show", "--name-only", "--format=", "HEAD"),
    ).toContain(`cooked/${id}.json`);
  });
});
