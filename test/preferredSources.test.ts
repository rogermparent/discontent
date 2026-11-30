import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_PREFERRED_SOURCES,
  PREFERRED_SOURCES_MAX,
  PreferredSourcesError,
  parsePreferredSources,
  preferredSourceKey,
} from "../websites/recipe-website/editor/controller/agent/preferredSourcesCheck";

/*
 * 51g (b03): the preferred recipe sources are a setting. The check keeps
 * registrable domains, deduped in order, at most ten; an empty list is
 * allowed; the store defaults to Sally's when nothing is saved.
 */

describe("parsePreferredSources", () => {
  it("cuts a typed site or page to its registrable domain", () => {
    expect(preferredSourceKey("https://www.Example.com/recipes/x")).toBe(
      "example.com",
    );
    expect(preferredSourceKey("  Sallysbakingaddiction.com ")).toBe(
      "sallysbakingaddiction.com",
    );
    expect(preferredSourceKey("two words")).toBeUndefined();
    expect(preferredSourceKey("")).toBeUndefined();
  });

  it("refuses what is not a registrable site", () => {
    for (const bad of [
      "localhost",
      "localhost:3000",
      "example.com:8080",
      "127.0.0.1",
      "169.254.169.254",
      "[::1]",
      "co.uk",
      "example",
      "*.com",
      "-foo.com",
      "foo-.com",
      "foo_bar.com",
      "foo..com",
      "user@example.com",
    ]) {
      expect(preferredSourceKey(bad), bad).toBeUndefined();
      expect(() => parsePreferredSources([bad]), bad).toThrow(
        PreferredSourcesError,
      );
    }
    expect(preferredSourceKey("shop.bbcgoodfood.co.uk")).toBe(
      "bbcgoodfood.co.uk",
    );
    expect(preferredSourceKey("https://x-y.example.com./a?b")).toBe(
      "example.com",
    );
  });

  it("keeps a hosted blog its own site, and refuses a bare platform (53b review)", () => {
    expect(preferredSourceKey("https://myblog.blogspot.com/2024/pie")).toBe(
      "myblog.blogspot.com",
    );
    expect(preferredSourceKey("me.github.io")).toBe("me.github.io");
    expect(preferredSourceKey("https://www.cook.wordpress.com/x")).toBe(
      "cook.wordpress.com",
    );
    expect(preferredSourceKey("cook.substack.com")).toBe("cook.substack.com");
    for (const bare of [
      "blogspot.com",
      "github.io",
      "wordpress.com",
      "substack.com",
    ]) {
      expect(preferredSourceKey(bare), bare).toBeUndefined();
    }
    /* An ordinary site is cut as before. */
    expect(preferredSourceKey("recipes.sallysbakingaddiction.com")).toBe(
      "sallysbakingaddiction.com",
    );
  });

  it("dedupes keeping the first, skips blanks, and allows an empty list", () => {
    expect(
      parsePreferredSources([
        "a.com",
        "https://www.b.com/x",
        "A.com",
        "  ",
        "b.com",
      ]),
    ).toEqual(["a.com", "b.com"]);
    expect(parsePreferredSources([])).toEqual([]);
  });

  it("refuses what is not a site, and more than ten", () => {
    expect(() => parsePreferredSources("a.com")).toThrow(PreferredSourcesError);
    expect(() => parsePreferredSources([3])).toThrow(PreferredSourcesError);
    expect(() => parsePreferredSources(["not a site"])).toThrow(/not a site/);
    const many = Array.from(
      { length: PREFERRED_SOURCES_MAX + 1 },
      (_, index) => `site${index}.com`,
    );
    expect(() => parsePreferredSources(many)).toThrow(/At most 10/);
    expect(parsePreferredSources(many.slice(0, 10))).toHaveLength(10);
  });

  it("defaults to Sally's", () => {
    expect([...DEFAULT_PREFERRED_SOURCES]).toEqual([
      "sallysbakingaddiction.com",
    ]);
  });
});

describe("the saved list", () => {
  let dir: string;
  const saved = process.env.SETTINGS_DIRECTORY;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "preferred-sources-"));
    process.env.SETTINGS_DIRECTORY = dir;
  });
  afterEach(async () => {
    if (saved === undefined) delete process.env.SETTINGS_DIRECTORY;
    else process.env.SETTINGS_DIRECTORY = saved;
    await rm(dir, { recursive: true, force: true });
  });

  it("reads the default until saved, then what was saved, empty included", async () => {
    const { readPreferredSources, writePreferredSources } =
      await import("../websites/recipe-website/editor/controller/agent/preferredSources");
    expect(await readPreferredSources()).toEqual(["sallysbakingaddiction.com"]);
    expect(
      await writePreferredSources(["https://www.x.com/a", "y.com", "x.com"]),
    ).toEqual(["x.com", "y.com"]);
    expect(await readPreferredSources()).toEqual(["x.com", "y.com"]);
    await writePreferredSources([]);
    expect(await readPreferredSources()).toEqual([]);
    await expect(writePreferredSources(["no way"])).rejects.toMatchObject({
      code: "validation",
    });
    expect(await readPreferredSources()).toEqual([]);
  });

  /* 53b review (finding 5): the switch that lets the curator write fails
   * closed; only a missing file or key reads as Roger's default, on. */
  it("reads the auto-import switch on only when unset or true", async () => {
    const { readPreferredSourcesAutoImport, writePreferredSourcesAutoImport } =
      await import("../websites/recipe-website/editor/controller/agent/preferredSources");
    const file = join(dir, "settings.json");
    expect(await readPreferredSourcesAutoImport()).toBe(true);
    await writeFile(file, JSON.stringify({ footerNote: "x" }));
    expect(await readPreferredSourcesAutoImport()).toBe(true);
    await writePreferredSourcesAutoImport(false);
    expect(await readPreferredSourcesAutoImport()).toBe(false);
    await writePreferredSourcesAutoImport(true);
    expect(await readPreferredSourcesAutoImport()).toBe(true);
    await writeFile(
      file,
      JSON.stringify({ preferredSourcesAutoImport: "yes" }),
    );
    expect(await readPreferredSourcesAutoImport()).toBe(false);
    await writeFile(file, "{ not json");
    expect(await readPreferredSourcesAutoImport()).toBe(false);
    /* A settings path that is not a file cannot be read: off. */
    await rm(file);
    await mkdir(file);
    expect(await readPreferredSourcesAutoImport()).toBe(false);
  });
});
