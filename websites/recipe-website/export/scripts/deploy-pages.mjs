/*
 * `pnpm run deploy`: publishes the built `out/` to Cloudflare Pages, live.
 * The editor's Export page runs this for its Deploy button.
 *
 *   node scripts/deploy-pages.mjs [--check]
 *
 * `--check` looks `out/` over and stops there: nothing is sent.
 *
 * The project is `CLOUDFLARE_PAGES_PROJECT`, else the one below, and must
 * exist first (docs/deploy-export.md). The credential is wrangler's own: a
 * `wrangler login` on this machine, or `CLOUDFLARE_API_TOKEN`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_PROJECT = "rogermparent-recipes";
/** The production branch the project is created with, so a deploy is live. */
const PRODUCTION_BRANCH = "main";
/** Pages' limits: files a site on the free plan, and bytes a file. */
export const MAX_FILES = 20_000;
export const MAX_BYTES = 25 * 1024 * 1024;
/** `testBuild.ts`'s marker: a Playwright build is never published. */
const TEST_BUILD_MARKER = ".playwright-export";

/** What is in `out/`, and why it can't be published (none: it can). */
export function checkBuild(
  out,
  { maxFiles = MAX_FILES, maxBytes = MAX_BYTES } = {},
) {
  if (!existsSync(join(out, "index.html"))) {
    return { files: 0, problems: [`${out} holds no build. Build first.`] };
  }
  if (existsSync(join(out, TEST_BUILD_MARKER))) {
    return {
      files: 0,
      problems: [`${out} is a test build. Build the export again first.`],
    };
  }
  const problems = [];
  let files = 0;
  const walk = (directory) => {
    for (const name of readdirSync(directory)) {
      const path = join(directory, name);
      const stats = statSync(path);
      if (stats.isDirectory()) {
        walk(path);
        continue;
      }
      files++;
      if (stats.size > maxBytes) {
        const mib = (stats.size / 1024 / 1024).toFixed(1);
        problems.push(
          `${relative(out, path)} is ${mib} MiB; Pages takes files up to ` +
            `${maxBytes / 1024 / 1024} MiB.`,
        );
      }
    }
  };
  walk(out);
  if (files > maxFiles) {
    problems.push(`${files} files; Pages takes ${maxFiles} on the free plan.`);
  }
  return { files, problems };
}

/*
 * `--force`: run by a coding agent, wrangler answers a missing Pages project
 * by making a Worker instead. This site is a Pages project, so a missing one
 * should fail.
 */
export function deployArgs(out, project) {
  return [
    ...["pages", "deploy", out],
    ...["--project-name", project],
    ...["--branch", PRODUCTION_BRANCH],
    "--commit-dirty=true",
    "--force",
  ];
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const out = join(root, "out");
  const project =
    process.env.CLOUDFLARE_PAGES_PROJECT?.trim() || DEFAULT_PROJECT;
  const { files, problems } = checkBuild(out);
  if (problems.length > 0) {
    console.error(["Not deployed:", ...problems].join("\n- "));
    return 1;
  }
  console.log(`${files} of ${MAX_FILES} files Pages takes.`);
  if (process.argv.includes("--check")) return 0;
  console.log(`Publishing to the Pages project ${project}.`);
  const { status, error } = spawnSync(
    join(root, "node_modules", ".bin", "wrangler"),
    deployArgs(out, project),
    { cwd: root, stdio: "inherit" },
  );
  if (error) console.error(error.message);
  return status ?? 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = main();
}
