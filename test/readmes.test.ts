import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The repository's front page, held to what is here: it once listed six of the
 * eight packages. Every package and website has a row in the root README, a
 * README and a description of its own, and every link or picture in those
 * READMEs that points into the repository leads somewhere. The pictures on the
 * front page are the browser tests' own baselines, so this also says when one
 * has been renamed.
 */

const ROOT = resolve(__dirname, "..");

function foldersOf(parent: string): string[] {
  return readdirSync(join(ROOT, parent))
    .filter((name) => statSync(join(ROOT, parent, name)).isDirectory())
    .map((name) => `${parent}/${name}`);
}

const packages = foldersOf("packages").filter((folder) =>
  existsSync(join(ROOT, folder, "package.json")),
);
const websites = foldersOf("websites");
/** The one in `LICENSE`, which every package says too. */
const license = readFileSync(join(ROOT, "LICENSE"), "utf8").startsWith("MIT ")
  ? "MIT"
  : "the one LICENSE names";
const front = readFileSync(join(ROOT, "README.md"), "utf8");

/** What a README points at, less code samples, web addresses and anchors. */
function localTargets(file: string): string[] {
  const text = readFileSync(join(ROOT, file), "utf8")
    .replace(/^```[\s\S]*?^```/gm, "")
    .replace(/`[^`\n]*`/g, "");
  const targets = [
    ...[...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]),
    ...[...text.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)].map((match) => match[1]),
  ];
  return targets
    .filter((target) => !/^(https?:|mailto:|#)/.test(target))
    .map((target) => decodeURI(target.split("#")[0]));
}

describe("the front page", () => {
  it.each([...packages, ...websites])("has a row for %s", (folder) => {
    expect(front).toMatch(
      new RegExp(`^\\| \\[\`[^\`]+\`\\]\\(${folder}\\) +\\| \\S`, "m"),
    );
  });
});

describe("each package", () => {
  it.each(packages)("%s says what it is", (folder) => {
    const manifest = JSON.parse(
      readFileSync(join(ROOT, folder, "package.json"), "utf8"),
    );
    expect(manifest.description?.trim()).toBeTruthy();
    expect(front).toContain(`[\`${manifest.name}\`](${folder})`);
    expect(manifest.license).toBe(license);
  });
});

describe("the READMEs", () => {
  it.each([
    "README.md",
    "packages/cms/docs/README.md",
    ...[...packages, ...websites].map((folder) => `${folder}/README.md`),
  ])("%s is there, and its links lead somewhere", (file) => {
    const missing = localTargets(file).filter(
      (target) => !existsSync(resolve(ROOT, dirname(file), target)),
    );
    expect(missing).toEqual([]);
  });
});
