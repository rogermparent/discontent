/*
 * Records the demo clips: `pnpm --filter discontent-demo-clips record`.
 *
 *   --only import,build   some of the clips
 *   --theme dark          one theme (both otherwise)
 *   --built               the editor and the blog are built already
 *
 * Clips and posters land in `out/`, with `clips.json` saying what each is.
 * README.md says what a machine needs.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { SIZE, compose } from "./lib/compose.mjs";
import { signIn } from "./lib/page.mjs";
import { BLOG, EDITOR, EXPORT, OUT, WORK } from "./lib/paths.mjs";
import {
  EDITOR_BUILD,
  PORTS,
  startBlog,
  startEditor,
  stopAll,
} from "./lib/servers.mjs";
import { PAGE, Take } from "./lib/take.mjs";
import { serveBakingPage } from "./sample/bakingPage.mjs";
import { makeBlog } from "./sample/blog.mjs";
import { SIGN_IN, makeKitchen } from "./sample/kitchen.mjs";

const CLIPS = {
  import:
    "A recipe's link is pasted into the editor, one amount is changed, a line is added, and the saved recipe opens on its own page.",
  post: "A post is written on a small sample blog, published, and shows first on the front page.",
  build:
    "The editor's Build button turns the recipes into a static site, which then opens without the editor.",
  publish:
    "The editor's Deploy button sends the built site to a practice host on the same machine, which then serves it.",
};

const { values: flags } = parseArgs({
  options: {
    only: { type: "string", default: Object.keys(CLIPS).join() },
    theme: { type: "string", default: "light,dark" },
    built: { type: "boolean", default: false },
  },
});
const names = Object.keys(CLIPS).filter((name) =>
  flags.only.split(",").includes(name),
);
const address = (port) => `http://localhost:${port}`;
const places = {
  editor: address(PORTS.editor),
  blog: address(PORTS.blog),
  site: address(PORTS.site),
};

/*
 * Build writes `export/out` and links photos into `export/public`. In a
 * checkout someone publishes from, those are their site and their photos.
 */
if (existsSync(join(EDITOR, "content"))) {
  throw new Error("This checkout has real content. Record in a fresh one.");
}

async function clearExport() {
  for (const path of ["out", ".next", "public/image", "public/uploads"]) {
    await rm(join(EXPORT, path), { recursive: true, force: true });
  }
}

function build(cwd, env) {
  execFileSync("pnpm", ["build"], {
    cwd,
    env: { ...process.env, ...env },
    stdio: "inherit",
  });
}

async function record(name, theme, page, work) {
  const { default: film } = await import(`./clips/${name}.mjs`);
  const take = await Take.start(page, join(work, "captures", name));
  await film(take, page, places);
  const clip = await compose(browser, take, { name, theme, out: OUT });
  console.log(`${name} (${theme}): ${JSON.stringify(clip)}`);
  return {
    name,
    theme,
    about: CLIPS[name],
    video: `${name}-${theme}.mp4`,
    poster: `${name}-${theme}.jpg`,
    ...SIZE,
    ...clip,
    captions: take.captions.map(({ text }) => text),
  };
}

const needsEditor = names.some((name) => name !== "post");
if (!flags.built) {
  if (needsEditor) build(EDITOR, { ...EDITOR_BUILD, AUTH_SECRET: "build" });
  if (names.includes("post")) build(BLOG);
}

await rm(WORK, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
const baking = names.includes("import") ? await serveBakingPage(80) : undefined;
const made = [];
let failed = false;
try {
  for (const theme of flags.theme.split(",")) {
    const work = join(WORK, theme);
    await clearExport();
    if (needsEditor) {
      await makeKitchen(join(work, "kitchen"));
      await startEditor(work);
    }
    if (names.includes("post")) {
      await makeBlog(join(work, "blog"));
      await startBlog(work);
    }
    const context = await browser.newContext({
      viewport: PAGE,
      deviceScaleFactor: 2,
      colorScheme: theme,
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    /* The public site is dark unless its reader says otherwise. */
    await context.addInitScript((mode) => {
      localStorage.setItem("theme", mode);
      addEventListener("DOMContentLoaded", () => {
        const still = document.createElement("style");
        still.textContent = "* { caret-animation: manual !important }";
        document.head.append(still);
      });
    }, theme);
    const page = await context.newPage();
    if (needsEditor) await signIn(page, places.editor, SIGN_IN);
    for (const name of names) {
      try {
        made.push(await record(name, theme, page, work));
      } catch (error) {
        /* The other clips still get their turn. */
        console.error(`${name} (${theme}) failed:`, error);
        failed = true;
        await page
          .screenshot({ path: join(OUT, `${name}-${theme}-failed.png`) })
          .catch(() => undefined);
      }
    }
    await context.close();
    await stopAll();
  }
  await writeFile(
    join(OUT, "clips.json"),
    `${JSON.stringify(made, null, 2)}\n`,
  );
} finally {
  baking?.close();
  await browser.close();
  await stopAll();
  await clearExport();
}
if (failed) process.exitCode = 1;
