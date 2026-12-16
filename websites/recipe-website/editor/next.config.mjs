import { execFileSync } from "node:child_process";

/*
 * 64b: this build's stamp — `RECIPE_BUILD_STAMP` when the build sets one
 * (the Pi image), else the commit and the time of the build, e.g.
 * "2c6bbb62 2026-12-16 18:20Z". Inlined as `NEXT_PUBLIC_BUILD_STAMP`: the
 * service worker is registered with it, so a new build reaches an installed
 * app as an update.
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
    NEXT_PUBLIC_BUILD_STAMP: buildStamp(),
  },
  /*
   * 64b: what reaches an installed app without a reinstall. The worker and
   * the manifest are fetched fresh every time (a worker served from the HTTP
   * cache would hide a new build); pages are dynamic and already `no-store`;
   * `/_next/static/` is hashed and Next serves it `immutable`.
   */
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, max-age=0" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [{ key: "Cache-Control", value: "no-cache, max-age=0" }],
      },
    ];
  },
  // lmdb is a native module read at runtime; it is not in Next's default
  // external list, so it would otherwise be bundled into the server graph.
  serverExternalPackages: ["lmdb"],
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
