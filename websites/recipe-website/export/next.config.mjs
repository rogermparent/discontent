import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readNews } from "../common/whatsNew/readNews.mjs";
import { deviceSizes, EVERY_PHOTO_WIDTH, imageSizes } from "./imageSizes.mjs";

/*
 * 66d: this build's stamp — `RECIPE_BUILD_STAMP` when the build sets one,
 * else the code's commit, the time of the build to the second and a random
 * suffix, e.g. "2c6bbb62 2026-12-18 09:20:31Z 4f1a". The export is rebuilt
 * for new content as well as new code, so the time and the suffix are what
 * tell two builds apart (two in one minute too). Inlined as
 * `NEXT_PUBLIC_BUILD_STAMP`: the service worker is registered with it, so
 * each build reaches an installed copy as an update. Kept in
 * `RECIPE_BUILD_STAMP` once made, so every worker of one build (Next loads
 * this config more than once) agrees. (The editor's `next.config.mjs` gains
 * the same rule in epic 64b, PR #42.)
 */
function buildStamp() {
  if (process.env.RECIPE_BUILD_STAMP) return process.env.RECIPE_BUILD_STAMP;
  let commit = "unknown";
  try {
    commit = execFileSync("git", ["rev-parse", "--short=8", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    /* No git (a build from a tarball): the time alone. */
  }
  const at = new Date().toISOString().slice(0, 19).replace("T", " ");
  return `${commit} ${at}Z ${randomBytes(2).toString("hex")}`;
}

process.env.RECIPE_BUILD_STAMP ??= buildStamp();
/* What changed lately, for readers of the public site: only the lines marked
 * for them (`docs/whats-new.md`). */
process.env.RECIPE_WHATS_NEW ??= JSON.stringify(readNews({ everyone: true }));
/* 72a: when this build began, for the library's `asOf`: one time for every
 * worker of the build, as the stamp is. */
process.env.RECIPE_BUILD_AT ??= String(Date.now());

/** @type {import('next').NextConfig} */
const nextConfig = {
  // No AGENTS.md: since Next 16.4 `next dev` writes one into the app when it
  // detects a coding agent; this repo's agent notes live in the root CLAUDE.md.
  agentRules: false,
  output: "export",
  /*
   * 66d review: the Playwright suite builds into a folder of its own
   * (`EXPORT_OUT_DIR`: `playwright-out`, inside this package, since a
   * folder outside it breaks the CSS imports' resolution) and moves it away
   * — never `out/`, which the Export page's Deploy uploads. Unset, the export
   * is `out/` as always.
   */
  ...(process.env.EXPORT_OUT_DIR
    ? { distDir: process.env.EXPORT_OUT_DIR }
    : {}),
  env: {
    NEXT_PUBLIC_BUILD_STAMP: process.env.RECIPE_BUILD_STAMP,
    NEXT_PUBLIC_WHATS_NEW: process.env.RECIPE_WHATS_NEW,
    NEXT_PUBLIC_EVERY_PHOTO_WIDTH: String(EVERY_PHOTO_WIDTH),
  },
  // Fewer sizes a photo than Next's defaults: see `imageSizes.mjs`.
  images: { deviceSizes, imageSizes },
  // lmdb is a native module read at runtime; it is not in Next's default
  // external list, so it would otherwise be bundled into the server graph.
  serverExternalPackages: ["lmdb"],
};

export default nextConfig;
