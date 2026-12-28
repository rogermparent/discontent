import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readRecipeMark } from "recipe-website-common/controller/data/readRecipeMark";
import {
  markMetadata,
  readMark,
  sameMark,
} from "recipe-website-common/library/recipeMark";
import type { Recipe } from "recipe-website-common/controller/types";

/* What each site's recipe page says of its recipe, so Share can compare. */

let content: string;
const uploads = () => join(content, "uploads", "recipe", "naan", "uploads");
const photo = (bytes: string) =>
  writeFileSync(join(uploads(), "image.jpg"), bytes);

beforeEach(() => {
  content = mkdtempSync(join(tmpdir(), "recipe-mark-"));
  vi.stubEnv("CONTENT_DIRECTORY", content);
  mkdirSync(uploads(), { recursive: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(content, { recursive: true, force: true });
});

const naan = (more: Partial<Recipe> = {}): Recipe =>
  ({ name: "Naan", date: 1, image: "image.jpg", ...more }) as Recipe;

describe("a recipe's mark", () => {
  it("reads back off the page as it was written", async () => {
    photo("one");
    const mark = await readRecipeMark("naan", naan());
    const html = Object.entries(markMetadata(mark))
      .map(([name, value]) => `<meta name="${name}" content="${value}"/>`)
      .join("");
    expect(readMark(html)).toEqual(mark);
    expect(readMark("<h1>Naan</h1>")).toBeUndefined();
  });

  it("differs by the recipe, and by a new photo of the same name", async () => {
    photo("one");
    const mark = await readRecipeMark("naan", naan());
    expect(sameMark(mark, await readRecipeMark("naan", naan()))).toBe(true);
    const reworded = await readRecipeMark(
      "naan",
      naan({ name: "Garlic naan" }),
    );
    expect(sameMark(mark, reworded)).toBe(false);
    photo("another");
    expect(sameMark(mark, await readRecipeMark("naan", naan()))).toBe(false);
  });

  it("a photo that can't be read is no difference", async () => {
    photo("one");
    const mark = await readRecipeMark("naan", naan());
    rmSync(join(uploads(), "image.jpg"));
    const without = await readRecipeMark("naan", naan());
    expect(without.photo).toBeUndefined();
    expect(sameMark(mark, without)).toBe(true);
  });
});
