/*
 * 66d: the static export, built from a fixture and served, for
 * `playwright.export.config.ts` — the export's first Playwright suite.
 *
 *   node playwright/export/serve-export.mjs   (from `editor/`)
 *
 * 1. Copies the fixture (`EXPORT_FIXTURE`, default `export-pwa`) to
 *    `editor/test-export/content` — never the fixture itself (the build opens
 *    every index it reads), and never `editor/content`, the real repo.
 * 2. Builds `../export` against the copy (`next build`, production), with a
 *    build stamp of its own.
 * 3. Copies the build's transformed photos and the uploads into `out/image`
 *    and `out/uploads` — what the editor's Build does with symlinks under
 *    `export/public/`, which in the main checkout point at the real content
 *    and are left alone here.
 * 4. Serves `out/` with `serve` (clean URLs, as Netlify's pretty URLs) on
 *    `PLAYWRIGHT_EXPORT_PORT` (default 3029), in the foreground.
 *
 * `export/out` is the Export page's build, which Deploy uploads: a run
 * refuses to overwrite an `out/` it did not make (no `.playwright-export`
 * marker) unless `EXPORT_TEST_FORCE=1`, so a test build can never be
 * deployed by mistake from the main checkout.
 */
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const editor = resolve(here, "..", "..");
const exportDir = resolve(editor, "..", "export");
const fixture = process.env.EXPORT_FIXTURE || "export-pwa";
const port = process.env.PLAYWRIGHT_EXPORT_PORT || "3029";
const testRoot = resolve(editor, "test-export");
const content = resolve(testRoot, "content");
const out = resolve(exportDir, "out");
const MARKER = ".playwright-export";

function fail(message) {
  console.error(`serve-export: ${message}`);
  process.exit(1);
}

if (
  existsSync(out) &&
  !existsSync(resolve(out, MARKER)) &&
  process.env.EXPORT_TEST_FORCE !== "1"
) {
  fail(
    `${out} holds a build this script did not make (the Export page's?). ` +
      "Move it away, or set EXPORT_TEST_FORCE=1 to replace it.",
  );
}

rmSync(testRoot, { recursive: true, force: true });
mkdirSync(testRoot, { recursive: true });
cpSync(
  resolve(editor, "playwright", "fixtures", "test-content", fixture),
  content,
  {
    recursive: true,
  },
);

const stamp = `test-${new Date().toISOString()}`;
const build = spawnSync("pnpm", ["exec", "next", "build"], {
  cwd: exportDir,
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: "production",
    CONTENT_DIRECTORY: content,
    RECIPE_BUILD_STAMP: stamp,
  },
});
if (build.status !== 0) fail(`next build exited ${build.status}`);

for (const [from, to] of [
  ["transformed-images", "image"],
  ["uploads", "uploads"],
]) {
  const source = resolve(content, from);
  if (existsSync(source)) {
    rmSync(resolve(out, to), { recursive: true, force: true });
    cpSync(source, resolve(out, to), { recursive: true, dereference: true });
  }
}
writeFileSync(resolve(out, MARKER), `${stamp}\n`);

const server = spawn(
  "pnpm",
  ["exec", "serve", "out", "-l", port, "--no-clipboard"],
  { cwd: exportDir, stdio: "inherit" },
);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.kill(signal));
}
server.on("exit", (code) => process.exit(code ?? 0));
