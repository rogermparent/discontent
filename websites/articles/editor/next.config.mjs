import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The workspace root, pinned: Next otherwise infers it from the outermost
// lockfile it finds, which from a git worktree is the main checkout's.
const workspaceRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

/** @type {import('next').NextConfig} */
const nextConfig = {
  // No AGENTS.md: this repo's agent notes live in the root CLAUDE.md.
  agentRules: false,
  devIndicators: false,
  outputFileTracingRoot: workspaceRoot,
  turbopack: { root: workspaceRoot },
  serverExternalPackages: ["lmdb"],
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        /* A case's address is made of its title: no site it links to, and no
           search engine, is told it. */
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
      ],
    },
  ],
};

export default nextConfig;
