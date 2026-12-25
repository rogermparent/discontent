/* Starting, waiting for and stopping the apps a clip films. */
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { BAKING_HOST } from "../sample/bakingPage.mjs";
import { KITCHEN } from "../sample/kitchen.mjs";
import { ACCOUNT, PROJECT } from "../stand-in/host.mjs";
import { BLOG, CLIPS, EDITOR, EXPORT } from "./paths.mjs";

export const PORTS = {
  editor: 3000,
  blog: 3001,
  site: 3002,
  practiceApi: 3003,
  practiceSite: 3004,
};

const running = new Set();

export async function start(command, args, { cwd, env, url }) {
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "inherit", "inherit"],
    detached: true,
  });
  running.add(child);
  child.on("exit", () => running.delete(child));
  for (let tries = 0; tries < 240; tries++) {
    if (child.exitCode !== null) throw new Error(`${command} ${args} ended`);
    if (
      await fetch(url).then(
        () => true,
        () => false,
      )
    )
      return () => stop(child);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Nothing answered at ${url}`);
}

/** The whole group: `next start` leaves a child of its own otherwise. */
async function stop(child) {
  if (!running.has(child)) return;
  const ended = new Promise((resolve) => child.once("exit", resolve));
  process.kill(-child.pid, "SIGTERM");
  await ended;
}

export async function stopAll() {
  await Promise.all([...running].map(stop));
}

/** What the editor is built with. */
export const EDITOR_BUILD = { NEXT_PUBLIC_SITE_TITLE: KITCHEN };

/**
 * The recipe editor on sample content: a test server, so it takes the test
 * sign-in and may read the made-up baking site on this machine. No model, no
 * search and no queue but its own. Its Deploy reaches the practice host only.
 */
export async function startEditor(work) {
  const deployTo = join(work, "pages.env");
  await mkdir(work, { recursive: true });
  await writeFile(
    deployTo,
    `CLOUDFLARE_ACCOUNT_ID=${ACCOUNT}\nCLOUDFLARE_PAGES_PROJECT=${PROJECT}\n` +
      "CLOUDFLARE_API_TOKEN=practice-only\n",
    { mode: 0o600 },
  );
  const jobs = join(work, "jobs");
  /* What a build prints at a desk, not on GitHub's machines. */
  const github = Object.keys(process.env).filter((name) =>
    /^(CI|GITHUB_\w+)$/.test(name),
  );
  return start("node_modules/.bin/next", ["start", "-p", `${PORTS.editor}`], {
    cwd: EDITOR,
    url: `http://localhost:${PORTS.editor}/api/version`,
    env: {
      ...EDITOR_BUILD,
      NODE_ENV: "production",
      TEST_MODE: "true",
      ...Object.fromEntries(github.map((name) => [name, undefined])),
      NEXT_TELEMETRY_DISABLED: "1",
      AUTH_SECRET: "demo-clips-only-not-a-secret",
      CONTENT_DIRECTORY: join(work, "kitchen"),
      SETTINGS_DIRECTORY: join(work, "settings"),
      RECIPE_DEFAULT_COLOR_MODE: "system",
      RECIPE_JOBS_DIR: jobs,
      RECIPE_QUEUE_DIR: join(jobs, "queue"),
      RECIPE_PROC_DIR: join(jobs, "no-proc"),
      RECIPE_DRM_DIR: join(jobs, "no-drm"),
      RECIPE_GPU_ACQUIRE_CMD: "",
      RECIPE_GPU_RELEASE_CMD: "",
      RECIPE_POLITE_GAP_MS: "0",
      RECIPE_LLM_URL: "",
      RECIPE_LLM_API: "",
      RECIPE_LLM_API_KEY: "",
      RECIPE_LLM_CLAUDE_API_KEY: "",
      RECIPE_AGENT_MODEL: "",
      RECIPE_LLM_VISION_MODEL: "",
      RECIPE_SEARCH_URL: "",
      RECIPE_TEST_FETCH_ALLOW: BAKING_HOST,
      PAGES_DEPLOY_CONFIG: deployTo,
      PRACTICE_HOST_API: `http://localhost:${PORTS.practiceApi}/client/v4`,
      PATH: [join(CLIPS, "stand-in", "bin"), process.env.PATH].join(delimiter),
    },
  });
}

export async function startBlog(work) {
  return start("node_modules/.bin/next", ["start", "-p", `${PORTS.blog}`], {
    cwd: BLOG,
    url: `http://localhost:${PORTS.blog}/write`,
    env: { NODE_ENV: "production", CONTENT_DIRECTORY: join(work, "blog") },
  });
}

/** The built site, as files. */
export async function startSite() {
  return start(
    "node_modules/.bin/serve",
    [join(EXPORT, "out"), "-l", `${PORTS.site}`, "--no-clipboard", "-L"],
    { cwd: CLIPS, url: `http://localhost:${PORTS.site}/` },
  );
}
