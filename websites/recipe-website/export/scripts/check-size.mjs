/*
 * Builds the public site at a real site's size, from made-up recipes, and
 * fails when it has outgrown its limits: how many files it is (Cloudflare Pages
 * takes 20,000), what a page weighs, and what the first search downloads. The
 * other suites build a few dozen recipes, where none of this shows.
 *
 *   node scripts/check-size.mjs [--recipes 1500]
 *
 * Everything it makes is in `export/size-check/`, which it deletes first. It
 * reads no real content, and never writes `out/`.
 *
 * Over a limit? Find what grew before raising it. The file limits are what keep
 * the site publishable, so a new file for every recipe needs a reason
 * (`docs/deploy-export.md`).
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { forgetLastBuild } from "@discontent/publish/forgetLastBuild.mjs";
import { siteSize } from "@discontent/publish/siteSize.mjs";

const exportDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const editor = resolve(exportDir, "..", "editor");
const asked = process.argv.indexOf("--recipes");
const recipes = asked === -1 ? 1500 : Number(process.argv[asked + 1]);

/** Inside the package, as `serve-export.mjs` says why. */
const WORK = "size-check";
const work = join(exportDir, WORK);
const content = join(work, "content");
const out = join(work, "out");

function run(command, args, cwd, env = {}) {
  const { status } = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  if (status !== 0) {
    console.error(`check-size: ${command} ${args.join(" ")} exited ${status}`);
    process.exit(1);
  }
}

rmSync(work, { recursive: true, force: true });
run(
  "pnpm",
  [
    ...["exec", "tsx", "scripts/make-large-site.ts", content],
    ...["--recipes", String(recipes)],
  ],
  editor,
);
/* Or some lists would be an earlier build's, as `pnpm run build` knows. */
forgetLastBuild(exportDir);
const started = Date.now();
run("pnpm", ["exec", "next", "build"], exportDir, {
  NODE_ENV: "production",
  CONTENT_DIRECTORY: content,
  ROOT_URL: "https://recipes.example.com",
  EXPORT_OUT_DIR: `${WORK}/out`,
});
const buildSeconds = Math.round((Date.now() - started) / 1000);
/* What the editor's Build has in `public/`, linked to the real content. */
for (const [from, to] of [
  ["transformed-images", "image"],
  ["uploads", "uploads"],
]) {
  rmSync(join(out, to), { recursive: true, force: true });
  cpSync(join(content, from), join(out, to), { recursive: true });
}
run("node", ["scripts/finish-build.mjs", out], exportDir);

const kb = (bytes) => Math.round(bytes / 1024);
const gzipped = (path) => gzipSync(readFileSync(join(out, path))).length;
const raw = (path) => readFileSync(join(out, path)).length;
/** A page's scripts, as a browser downloads them. */
const scripts = (page) =>
  [
    ...new Set(
      [
        ...readFileSync(join(out, page), "utf8").matchAll(
          /<script[^>]* src="\/([^"?]+)/g,
        ),
      ].map(([, path]) => path),
    ),
  ].reduce((total, path) => total + gzipped(path), 0);

const size = siteSize(out);
const inFolder = (folder) =>
  existsSync(join(out, folder))
    ? readdirSync(join(out, folder), {
        recursive: true,
        withFileTypes: true,
      }).filter((entry) => entry.isFile()).length
    : 0;
const ofRecipes = ["recipe", "image/uploads/recipe", "uploads/recipe"].reduce(
  (total, folder) => total + inFolder(folder),
  0,
);
const recipePage = `recipe/${
  readdirSync(join(out, "recipe"))
    .filter((name) => name.endsWith(".html"))
    .sort()[0]
}`;

/** What is measured, and the most it may be: a tenth over what it was when set. */
const checks = [
  ["Files a recipe", Math.round((ofRecipes / recipes) * 100) / 100, 8.3],
  ["Files beside the recipes' own", size.files - ofRecipes, 2300],
  ["Recipe page, compressed (KB)", kb(gzipped(recipePage)), 26],
  ["Recipe page's scripts, compressed (KB)", kb(scripts(recipePage)), 550],
  ["Home page, compressed (KB)", kb(gzipped("index.html")), 40],
  ["Home page's scripts, compressed (KB)", kb(scripts("index.html")), 440],
  [
    "First search's data, a recipe (bytes)",
    Math.round(raw("search/all") / recipes),
    450,
  ],
  [
    "Every recipe as one file, a recipe (bytes)",
    Math.round(raw("library/all") / recipes),
    2200,
  ],
];
console.log(
  `\n${recipes} recipes: ${size.files} files of ${size.maxFiles}, room for ` +
    `about ${size.room} more. Built in ${buildSeconds} s.\n`,
);
let over = 0;
for (const [what, measured, most] of checks) {
  const bad = measured > most;
  if (bad) over++;
  console.log(
    `${bad ? "OVER" : "ok  "}  ${what}: ${measured} (at most ${most})`,
  );
}
if (over > 0) process.exitCode = 1;
