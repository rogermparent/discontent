import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The workspace root, pinned: Next otherwise infers it from the outermost
// lockfile it finds, which from a git worktree is the main checkout's.
const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** @type {import('next').NextConfig} */
const nextConfig = {
  // No AGENTS.md: this repo's agent notes live in the root CLAUDE.md.
  agentRules: false,
  devIndicators: false,
  outputFileTracingRoot: workspaceRoot,
  turbopack: { root: workspaceRoot },
  // Two copies of the app in one checkout each need a build folder of their
  // own under `next dev`.
  /* A service worker the browser holds on to can't be put right by an update. */
  headers: async () => [
    {
      source: "/:worker(sw|sw-timers|sw-due).js",
      headers: [{ key: "Cache-Control", value: "no-cache" }],
    },
  ],
  distDir: process.env.TODO_DIST_DIR || ".next",
};

export default nextConfig;
