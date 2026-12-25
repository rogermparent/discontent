import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** @type {import('next').NextConfig} */
const nextConfig = {
  // No AGENTS.md: this repo's agent notes live in the root CLAUDE.md.
  agentRules: false,
  devIndicators: false,
  outputFileTracingRoot: workspaceRoot,
  turbopack: { root: workspaceRoot },
  transpilePackages: ["@discontent/cms", "@discontent/component-library"],
  // A native module, read at runtime.
  serverExternalPackages: ["lmdb"],
};

export default nextConfig;
