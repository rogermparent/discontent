/*
 * 66d: the static export, built from a fixture and served, for
 * `playwright.export.config.ts` — the export's first Playwright suite.
 *
 *   node playwright/export/serve-export.mjs   (from `editor/`)
 *
 * 1. Copies the fixture (`EXPORT_FIXTURE`, default `export-pwa`) to
 *    `editor/test-export/content` — never the fixture itself (the build opens
 *    every index it reads), and never `editor/content`, the real repo.
 * 2. Builds `../export` against the copy (`next build`, production) twice,
 *    each with a build stamp of its own: `editor/test-export/out` is served,
 *    `editor/test-export/build-b` is the "next deploy" the update spec swaps
 *    in (`support.ts`'s `serveBuild`). Never into `export/out`, the folder
 *    the Export page's Deploy uploads (66d review): Next writes to
 *    `export/playwright-out` (`EXPORT_OUT_DIR`, gitignored) and the build is
 *    moved to `editor/test-export/` at once. Each carries a
 *    `.playwright-export` marker Deploy refuses.
 * 3. Copies the fixture's transformed photos and uploads into each build's
 *    `image/` and `uploads/` — what the editor's Build does with symlinks
 *    under `export/public/`, which in the main checkout point at the real
 *    content and are left alone here.
 * 4. Finishes each build as the export's own `build` does
 *    (`finish-build.mjs`): fewer files, and `_redirects` for the shared ones.
 * 5. Serves `test-export/out` with `serve` (clean URLs, as Cloudflare
 *    Pages') on `PLAYWRIGHT_EXPORT_PORT` (default 3029), in the foreground.
 *    `serve` has rules of its own, so it is given `_redirects` in its words.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const editor = resolve(here, "..", "..");
const exportDir = resolve(editor, "..", "export");
const fixture = process.env.EXPORT_FIXTURE || "export-pwa";
const port = process.env.PLAYWRIGHT_EXPORT_PORT || "3029";
const testRoot = resolve(editor, "test-export");
const content = resolve(testRoot, "content");
const MARKER = ".playwright-export";
/** Where `next build` writes (`EXPORT_OUT_DIR`, relative to `export/`). */
const BUILD_DIR = "playwright-out";
/**
 * The build served, and the next one (`support.ts` names both). The next one
 * has the year pages, as after the owner turned them on (`year.spec.ts`), and
 * another region's seasons (`in-season.spec.ts`).
 */
const BUILDS = [
  ["out", "a", { SITE_YEAR_PAGES: "", SITE_PRODUCE_REGION: "" }],
  [
    "build-b",
    "b",
    { SITE_YEAR_PAGES: "1", SITE_PRODUCE_REGION: "pacific-northwest" },
  ],
];

function fail(message) {
  console.error(`serve-export: ${message}`);
  process.exit(1);
}

rmSync(testRoot, { recursive: true, force: true });
rmSync(resolve(exportDir, BUILD_DIR), { recursive: true, force: true });
mkdirSync(testRoot, { recursive: true });
cpSync(
  resolve(editor, "playwright", "fixtures", "test-content", fixture),
  content,
  {
    recursive: true,
  },
);
/* Onion Soup's uploaded video (`"video": "clip.mp4"`), from the editor's
 * video fixture rather than a second copy in the repo. */
if (fixture === "export-pwa") {
  const clipDir = resolve(
    content,
    "uploads",
    "recipe",
    "onion-soup",
    "uploads",
  );
  mkdirSync(clipDir, { recursive: true });
  cpSync(
    resolve(editor, "playwright", "fixtures", "videos", "sample-video.mp4"),
    resolve(clipDir, "clip.mp4"),
  );
}

const at = new Date().toISOString();
for (const [dir, name, settings] of BUILDS) {
  const out = resolve(testRoot, dir);
  const stamp = `test-${name} ${at}`;
  const build = spawnSync("pnpm", ["exec", "next", "build"], {
    cwd: exportDir,
    stdio: "inherit",
    env: {
      ...process.env,
      ...settings,
      NODE_ENV: "production",
      CONTENT_DIRECTORY: content,
      RECIPE_BUILD_STAMP: stamp,
      /* The address `share.spec.ts` expects in the pages. */
      ROOT_URL: "https://recipes.example.com",
      /*
       * Inside the package (a distDir outside it breaks the CSS imports'
       * resolution), and never `out/`; moved out at once.
       */
      EXPORT_OUT_DIR: BUILD_DIR,
    },
  });
  if (build.status !== 0) fail(`next build (${dir}) exited ${build.status}`);
  const built = resolve(exportDir, BUILD_DIR);
  if (!existsSync(resolve(built, "index.html"))) {
    fail(`next build wrote no ${built}/index.html`);
  }
  renameSync(built, out);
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
  const finish = spawnSync("node", ["scripts/finish-build.mjs", out], {
    cwd: exportDir,
    stdio: "inherit",
  });
  if (finish.status !== 0)
    fail(`finish-build (${dir}) exited ${finish.status}`);
  writeFileSync(resolve(out, MARKER), `${stamp}\n`);
}

/* Both builds have the same rules: `serve` reads them once. */
const rewrites = readFileSync(resolve(testRoot, "out", "_redirects"), "utf8")
  .split("\n")
  .filter((line) => line.startsWith("/"))
  .map((line) => {
    const [source, destination, status] = line.split(" ");
    if (status !== "200") fail(`a rule serve-export can't read: ${line}`);
    return { source, destination };
  });
const serveConfig = resolve(testRoot, "serve.json");
writeFileSync(serveConfig, JSON.stringify({ rewrites }));

const server = spawn(
  "pnpm",
  [
    ...["exec", "serve", resolve(testRoot, "out"), "-l", port],
    ...["--no-clipboard", "--config", serveConfig],
  ],
  { cwd: exportDir, stdio: "inherit" },
);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.kill(signal));
}
server.on("exit", (code) => process.exit(code ?? 0));
