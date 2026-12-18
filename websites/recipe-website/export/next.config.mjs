import { execFileSync } from "node:child_process";

/*
 * 66d: this build's stamp — `RECIPE_BUILD_STAMP` when the build sets one,
 * else the code's commit and the time of the build, e.g.
 * "2c6bbb62 2026-12-18 09:20Z". The export is rebuilt for new content as
 * well as new code, so the time is what tells two builds apart. Inlined as
 * `NEXT_PUBLIC_BUILD_STAMP`: the service worker is registered with it, so
 * each build reaches an installed copy as an update. (The editor's
 * `next.config.mjs` gains the same rule in epic 64b, PR #42.)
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
  const at = new Date().toISOString().slice(0, 16).replace("T", " ");
  return `${commit} ${at}Z`;
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  // No AGENTS.md: since Next 16.4 `next dev` writes one into the app when it
  // detects a coding agent; this repo's agent notes live in the root CLAUDE.md.
  agentRules: false,
  output: "export",
  env: {
    NEXT_PUBLIC_BUILD_STAMP: buildStamp(),
  },
  // lmdb is a native module read at runtime; it is not in Next's default
  // external list, so it would otherwise be bundled into the server graph.
  serverExternalPackages: ["lmdb"],
};

export default nextConfig;
