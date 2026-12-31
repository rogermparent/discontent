/** @type {import('next').NextConfig} */
const nextConfig = {
  // No AGENTS.md: this repo's agent notes live in the root CLAUDE.md.
  agentRules: false,
  output: "export",
  // Native, and read while building: the list of articles.
  serverExternalPackages: ["lmdb"],
  // A test builds beside the site someone made, never over it.
  ...(process.env.ARTICLES_OUT ? { distDir: process.env.ARTICLES_OUT } : {}),
};

export default nextConfig;
