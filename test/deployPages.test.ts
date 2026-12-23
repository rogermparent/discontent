import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkBuild,
  deployArgs,
} from "../websites/recipe-website/export/scripts/deploy-pages.mjs";
import { trimImages } from "../websites/recipe-website/export/scripts/trim-images.mjs";
import { TEST_BUILD_MARKER } from "../websites/recipe-website/editor/src/app/(editor)/(settings)/export/testBuild";

/* The public site on Cloudflare Pages (docs/deploy-export.md). */
let root: string;
let out: string;

function put(file: string, content = "x") {
  const full = path.join(out, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
}
const has = (file: string) => existsSync(path.join(out, file));

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "deploy-pages-"));
  out = path.join(root, "out");
  mkdirSync(out);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("trimImages", () => {
  const photo = "uploads/recipe/pie/uploads/pie.jpg";

  it("keeps the export's widths and drops the editor's others", () => {
    put(photo);
    put(`image/${photo}/pie-w640q75.webp`);
    put(`image/${photo}/pie-w3840q75.webp`);
    expect(trimImages(out)).toEqual({ kept: 1, removed: 1 });
    expect(has(`image/${photo}/pie-w640q75.webp`)).toBe(true);
    expect(has(`image/${photo}/pie-w3840q75.webp`)).toBe(false);
  });

  it("drops a deleted recipe's photos, folders and all", () => {
    put(photo);
    put("image/uploads/recipe/gone/uploads/a.png/a-w640q75.webp");
    trimImages(out);
    expect(has("image/uploads/recipe/gone")).toBe(false);
  });

  it("keeps every photo of a build with no uploads folder", () => {
    put(`image/${photo}/pie-w640q75.webp`);
    expect(trimImages(out)).toEqual({ kept: 1, removed: 0 });
  });

  it("refuses a link, so the content's own photos are never touched", () => {
    const content = path.join(root, "transformed-images");
    mkdirSync(content);
    writeFileSync(path.join(content, "a-w3840q75.webp"), "x");
    symlinkSync(content, path.join(out, "image"));
    expect(() => trimImages(out)).toThrow(/is a link/);
    expect(existsSync(path.join(content, "a-w3840q75.webp"))).toBe(true);
  });
});

describe("checkBuild", () => {
  it("passes a build and counts its files", () => {
    put("index.html");
    put("recipe/pie.html");
    expect(checkBuild(out)).toEqual({ files: 2, problems: [] });
  });

  it("refuses no build and a test build", () => {
    expect(checkBuild(out).problems[0]).toMatch(/holds no build/);
    put("index.html");
    put(TEST_BUILD_MARKER);
    expect(checkBuild(out).problems[0]).toMatch(/is a test build/);
  });

  it("refuses too many files and names one too large", () => {
    put("index.html");
    put("uploads/clip.mp4", "12345");
    const { problems } = checkBuild(out, { maxFiles: 1, maxBytes: 4 });
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^uploads\/clip\.mp4 is/);
    expect(problems[1]).toMatch(/^2 files/);
  });
});

describe("the deploy", () => {
  it("is always the production branch of a Pages project", () => {
    const args = deployArgs("/x/out", "site");
    expect(args.slice(0, 7)).toEqual([
      ...["pages", "deploy", "/x/out"],
      ...["--project-name", "site"],
      ...["--branch", "main"],
    ]);
    expect(args).toContain("--force");
  });

  it("never marks Next's prefetch files as JSON", () => {
    const headers = readFileSync(
      path.resolve(
        __dirname,
        "../websites/recipe-website/export/public/_headers",
      ),
      "utf8",
    );
    const json = [
      ...headers.matchAll(/^(\/\S+)\n(?: .*\n)*? {2}Content-Type/gm),
    ];
    expect(json.map((m) => m[1])).toContain("/search/all");
    expect(json.map((m) => m[1]).filter((p) => p.endsWith("*"))).toEqual([
      "/recipes/page/*",
    ]);
  });
});
