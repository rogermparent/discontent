/* The sample blog's two earlier posts. The clip writes the third. */
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BLOG } from "../lib/paths.mjs";

const DAY = 86_400_000;

const POSTS = {
  "what-i-pack-for-a-day-out": {
    title: "What I pack for a day out",
    body: "Water, a dry pair of socks, and more snacks than seems reasonable.",
    daysAgo: 9,
  },
  "a-loop-around-the-reservoir": {
    title: "A loop around the reservoir",
    body: "Five flat miles, two herons, and one bench worth stopping at.",
    daysAgo: 23,
  },
};

export const NEW_POST = {
  title: "First frost on the ridge",
  body: [
    "The path was white by seven, and nobody else was on it.",
    "**Bring gloves**, and a flask.",
  ],
};

export async function makeBlog(content) {
  for (const [slug, { daysAgo, ...post }] of Object.entries(POSTS)) {
    const directory = join(content, "posts", "data", slug);
    await mkdir(directory, { recursive: true });
    await writeFile(
      join(directory, "post.json"),
      JSON.stringify({ ...post, date: Date.now() - daysAgo * DAY }, null, 2),
    );
  }
  execFileSync("node_modules/.bin/tsx", ["scripts/reindex.ts"], {
    cwd: BLOG,
    env: { ...process.env, CONTENT_DIRECTORY: content },
    stdio: "inherit",
  });
}
