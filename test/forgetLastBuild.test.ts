// @vitest-environment node
//
// Every static site's build starts by dropping what the last build read.

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { forgetLastBuild } from "../packages/publish/forgetLastBuild.mjs";

it("drops the data a build kept, and leaves the compiler's cache", () => {
  const site = mkdtempSync(join(tmpdir(), "last-build-"));
  for (const folder of ["fetch-cache", "turbopack"]) {
    mkdirSync(join(site, ".next/cache", folder), { recursive: true });
    writeFileSync(join(site, ".next/cache", folder, "one"), "");
  }
  forgetLastBuild(site);
  expect(readdirSync(join(site, ".next/cache"))).toEqual(["turbopack"]);
  forgetLastBuild(site);
  forgetLastBuild(join(site, "never built"));
  rmSync(site, { recursive: true });
});

it("is the first step of every site that is only built", () => {
  const websites = join(__dirname, "../websites");
  const scripts = readdirSync(websites)
    .map((site) => join(websites, site, "export/package.json"))
    .filter(existsSync)
    .map((file) => JSON.parse(readFileSync(file, "utf8")).scripts.build);
  expect(scripts.length).toBeGreaterThan(2);
  for (const build of scripts) {
    expect(build).toMatch(
      /^node \.\.\/\.\.\/\.\.\/packages\/publish\/forgetLastBuild\.mjs && next build/,
    );
  }
});
