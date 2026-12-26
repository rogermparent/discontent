import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readNews } from "../common/whatsNew/readNews.mjs";

/*
 * 64b: this build's stamp — `RECIPE_EDITOR_BUILD_STAMP` when the build sets
 * one, else the code's commit, the time of the build to the second and a random
 * suffix, e.g. "2c6bbb62 2026-12-19 09:20:31Z 4f1a" (the export's rule,
 * 66d). Inlined as `NEXT_PUBLIC_BUILD_STAMP`: the service worker is
 * registered with it, so each build reaches an installed app as an update.
 * Kept in `RECIPE_EDITOR_BUILD_STAMP` once made, so every worker of one
 * build (Next loads this config more than once) agrees. Not the export's
 * `RECIPE_BUILD_STAMP`: `next start` loads this file too, and the Export
 * page's build of the reader site inherits the editor's environment — one
 * name for both would give every export build the editor's stamp.
 */
function buildStamp() {
  if (process.env.RECIPE_EDITOR_BUILD_STAMP)
    return process.env.RECIPE_EDITOR_BUILD_STAMP;
  let commit = "unknown";
  try {
    commit = execFileSync("git", ["rev-parse", "--short=8", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    /* No git (a build from a tarball, the Pi image): the time alone. */
  }
  const at = new Date().toISOString().slice(0, 19).replace("T", " ");
  return `${commit} ${at}Z ${randomBytes(2).toString("hex")}`;
}

process.env.RECIPE_EDITOR_BUILD_STAMP ??= buildStamp();
/* What changed lately, for the notice after an update (`docs/whats-new.md`).
 * The Pi's image has no git history, so its build is given the list. */
process.env.RECIPE_EDITOR_WHATS_NEW ||= JSON.stringify(readNews());

/*
 * `scripts/workstation-editor.sh update` builds beside the `.next` the running
 * editor reads, and swaps the two when the build is whole. That build has type
 * settings of its own: `tsconfig.json` also covers the route types in `.next`,
 * which are the running build's, and a route the new code dropped would fail it.
 */
const updateBuild = process.env.RECIPE_EDITOR_UPDATE_BUILD
  ? {
      distDir: ".next-update",
      typescript: { tsconfigPath: "tsconfig.update.json" },
    }
  : {};

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...updateBuild,
  // No AGENTS.md: since Next 16.4 `next dev` writes one into the app when it
  // detects a coding agent; this repo's agent notes live in the root CLAUDE.md.
  agentRules: false,
  /*
   * `next dev` refuses its own dev resources (`/_next/*`, the HMR socket) to
   * a page whose Origin is not `localhost`. 47e's sign-in spec visits the
   * same server as `127.0.0.1` too — the multi-host regression test — so
   * allow that one loopback name. Dev only; `next start` ignores it.
   */
  allowedDevOrigins: ["127.0.0.1"],
  env: {
    // The editor is branded as the editor; deployments can override via env.
    // The public export app uses the neutral default from getSiteConfig().
    NEXT_PUBLIC_SITE_TITLE:
      process.env.NEXT_PUBLIC_SITE_TITLE || "Recipe Editor",
    // Which app a shared client module is in (U6: the browser list's
    // one-time migration defers in the editor, where the saved list lives).
    NEXT_PUBLIC_RECIPE_APP: "editor",
    NEXT_PUBLIC_BUILD_STAMP: process.env.RECIPE_EDITOR_BUILD_STAMP,
    NEXT_PUBLIC_WHATS_NEW: process.env.RECIPE_EDITOR_WHATS_NEW,
  },
  /*
   * 64b: what must reach an installed app fresh. The worker's scripts are
   * checked byte for byte on every update check, never from the HTTP cache.
   * Pages and the manifest are dynamic (`no-store` already) and
   * `/_next/static/` is hashed and `immutable`.
   */
  async headers() {
    const noCache = [{ key: "Cache-Control", value: "no-cache, max-age=0" }];
    return [
      { source: "/sw.js", headers: noCache },
      { source: "/sw-routes.js", headers: noCache },
      { source: "/sw-shopping.js", headers: noCache },
      { source: "/sw-outbox.js", headers: noCache },
      { source: "/sw-push.js", headers: noCache },
      { source: "/sw-away.js", headers: noCache },
      { source: "/sw-taken.js", headers: noCache },
      { source: "/sw-share.js", headers: noCache },
      { source: "/sw-refresh.js", headers: noCache },
    ];
  },
  // lmdb is a native module read at runtime; it is not in Next's default
  // external list, so it would otherwise be bundled into the server graph.
  // 69n: `web-push` (push notifications; ESM-only since 4.0) runs on Node's
  // crypto and https: loaded from node_modules at runtime, not bundled.
  serverExternalPackages: ["lmdb", "web-push"],
  // A production build against the real corpus renders hundreds of term and
  // tag pages through one LMDB env. On a loaded machine a page can wait on its
  // read longer than the 60 s default and fail the whole build (42s-T2: three
  // `/tags/[tag]` pages at load ~30). A page that is slow, not stuck, should
  // finish; a stuck one still fails, just later.
  staticPageGenerationTimeout: 180,
  experimental: {
    serverActions: {
      // Uploads come straight from phone cameras on the LAN (the Pi editor
      // ran with this as a local edit), and a few photos exceed 10 MB.
      bodySizeLimit: "100mb",
    },
  },
};

export default nextConfig;
