/*
 * `pnpm run deploy`: publishes the built `out/` to Cloudflare Pages, live.
 * The editor's Export page runs this for its Deploy button.
 *
 *   node scripts/deploy-pages.mjs             publish
 *   node scripts/deploy-pages.mjs --check     look `out/` over; sends nothing
 *   node scripts/deploy-pages.mjs --account   say which account and project a
 *                                             deploy would use; changes nothing
 *   node scripts/deploy-pages.mjs --create    make the project, once
 *
 * Where it goes is written down, never guessed: the account, the project and
 * a token for them come from a file outside the repository
 * (docs/deploy-export.md). Without it nothing runs, and a `wrangler login` or
 * `CLOUDFLARE_*` variable the machine happens to have is not used.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const API = "https://api.cloudflare.com/client/v4";
const CONFIG_KEYS = [
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_PAGES_PROJECT",
];
/** The production branch the project is created with, so a deploy is live. */
const PRODUCTION_BRANCH = "main";
/** Pages' limits: files a site on the free plan, and bytes a file. */
export const MAX_FILES = 20_000;
export const MAX_BYTES = 25 * 1024 * 1024;
/** `testBuild.ts`'s marker: a Playwright build is never published. */
const TEST_BUILD_MARKER = ".playwright-export";

/** What is in `out/`, and why it can't be published (none: it can). */
export function checkBuild(
  out,
  { maxFiles = MAX_FILES, maxBytes = MAX_BYTES } = {},
) {
  if (!existsSync(join(out, "index.html"))) {
    return { files: 0, problems: [`${out} holds no build. Build first.`] };
  }
  if (existsSync(join(out, TEST_BUILD_MARKER))) {
    return {
      files: 0,
      problems: [`${out} is a test build. Build the export again first.`],
    };
  }
  const problems = [];
  let files = 0;
  const walk = (directory) => {
    for (const name of readdirSync(directory)) {
      const path = join(directory, name);
      const stats = statSync(path);
      if (stats.isDirectory()) {
        walk(path);
        continue;
      }
      files++;
      if (stats.size > maxBytes) {
        const mib = (stats.size / 1024 / 1024).toFixed(1);
        problems.push(
          `${relative(out, path)} is ${mib} MiB; Pages takes files up to ` +
            `${maxBytes / 1024 / 1024} MiB.`,
        );
      }
    }
  };
  walk(out);
  if (files > maxFiles) {
    problems.push(`${files} files; Pages takes ${maxFiles} on the free plan.`);
  }
  return { files, problems };
}

/** Where the deploy settings are read from. */
export function configPath(env = process.env) {
  return (
    env.PAGES_DEPLOY_CONFIG ||
    join(homedir(), ".config", "recipe-deploy", "pages.env")
  );
}

/** The deploy settings, or why they can't be used. Never prints a value. */
export function readConfig(file) {
  if (!existsSync(file)) {
    return { problems: [`${file} is missing. See docs/deploy-export.md.`] };
  }
  const problems = [];
  if ((statSync(file).mode & 0o077) !== 0) {
    problems.push(`${file} can be read by others. Run: chmod 600 ${file}`);
  }
  const values = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const [, key, value] = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line) ?? [];
    if (key) values[key] = value.replace(/^(["'])(.*)\1$/, "$2");
  }
  for (const key of CONFIG_KEYS) {
    if (!values[key]) problems.push(`${file} has no ${key}.`);
  }
  if (
    values.CLOUDFLARE_ACCOUNT_ID &&
    !/^[0-9a-f]{32}$/.test(values.CLOUDFLARE_ACCOUNT_ID)
  ) {
    problems.push(`${file}: CLOUDFLARE_ACCOUNT_ID is not an account ID.`);
  }
  return {
    accountId: values.CLOUDFLARE_ACCOUNT_ID,
    token: values.CLOUDFLARE_API_TOKEN,
    project: values.CLOUDFLARE_PAGES_PROJECT,
    problems,
  };
}

/**
 * Asks Cloudflare what the token can reach, before anything is made or sent:
 * it must work for the account in the file and for no other one.
 */
export async function checkAccount(
  { accountId, token, project },
  request = fetch,
) {
  const get = async (path) => {
    const response = await request(`${API}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await response.json().catch(() => ({}));
    return { ok: response.ok && body.success === true, ...body };
  };
  const account = `the account ending ${accountId.slice(-4)}`;
  const projects = await get(`/accounts/${accountId}/pages/projects`);
  if (!projects.ok) {
    return { problems: [`Cloudflare refused the token for ${account}.`] };
  }
  const reachable = await get("/accounts");
  const accounts = reachable.ok ? (reachable.result ?? []) : [];
  if (accounts.some(({ id }) => id !== accountId)) {
    return {
      problems: [
        `The token also reaches other accounts. Make one for ${account} alone.`,
      ],
    };
  }
  const found = await get(`/accounts/${accountId}/pages/projects/${project}`);
  const missing = found.errors?.some(({ code }) => code === 8000007);
  if (!found.ok && !missing) {
    return { problems: [`Cloudflare could not look up project ${project}.`] };
  }
  return {
    name: accounts[0]?.name,
    exists: found.ok,
    address: found.result?.subdomain,
    problems: [],
  };
}

/**
 * The environment wrangler runs in: this file's account and token, and a home
 * of its own, so it finds no login, saved account or `.env` of the machine's.
 */
export function wranglerEnv({ accountId, token }, home, env = process.env) {
  const clean = Object.fromEntries(
    Object.entries(env).filter(
      ([key]) => !/^(CLOUDFLARE|CF|WRANGLER)_/.test(key),
    ),
  );
  return {
    ...clean,
    HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    WRANGLER_CACHE_DIR: join(home, "cache"),
    WRANGLER_SEND_METRICS: "false",
    CLOUDFLARE_ACCOUNT_ID: accountId,
    CLOUDFLARE_API_TOKEN: token,
  };
}

/*
 * `--force`: run by a coding agent, wrangler answers a missing Pages project
 * by making a Worker instead. This site is a Pages project, so a missing one
 * should fail.
 */
export function deployArgs(out, project) {
  return [
    ...["pages", "deploy", out],
    ...["--project-name", project],
    ...["--branch", PRODUCTION_BRANCH],
    "--commit-dirty=true",
    "--force",
  ];
}

export function createArgs(project) {
  return [
    ...["pages", "project", "create", project],
    ...["--production-branch", PRODUCTION_BRANCH],
    "--force",
  ];
}

function runWrangler(root, args, config) {
  const home = mkdtempSync(join(tmpdir(), "pages-deploy-"));
  try {
    const { status, error } = spawnSync(
      join(root, "node_modules", ".bin", "wrangler"),
      args,
      { cwd: home, stdio: "inherit", env: wranglerEnv(config, home) },
    );
    if (error) console.error(error.message);
    return status ?? 1;
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

function refuse(problems) {
  console.error(["Nothing was sent:", ...problems].join("\n- "));
  return 1;
}

async function main(flags) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const out = join(root, "out");
  const wantsAccount = flags.includes("--account");
  const wantsCreate = flags.includes("--create");

  if (!wantsAccount && !wantsCreate) {
    const { files, problems } = checkBuild(out);
    if (problems.length > 0) return refuse(problems);
    console.log(`${files} of ${MAX_FILES} files Pages takes.`);
    if (flags.includes("--check")) return 0;
  }

  const config = readConfig(configPath());
  if (config.problems.length > 0) return refuse(config.problems);
  const account = await checkAccount(config);
  if (account.problems.length > 0) return refuse(account.problems);
  console.log(
    `Cloudflare account: ${account.name ?? "(name not shown)"}, ID ending ` +
      `${config.accountId.slice(-4)}.`,
  );
  console.log(
    `Pages project: ${config.project}, ` +
      `${account.exists ? `at ${account.address}` : "not made yet"}.`,
  );
  if (wantsAccount) return 0;
  if (wantsCreate) {
    if (account.exists) return 0;
    return runWrangler(root, createArgs(config.project), config);
  }
  if (!account.exists) {
    return refuse([`Make the project first: --create.`]);
  }
  return runWrangler(root, deployArgs(out, config.project), config);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await main(process.argv.slice(2)).catch((error) => {
    console.error(`Nothing was sent: ${error.message}`);
    return 1;
  });
}
