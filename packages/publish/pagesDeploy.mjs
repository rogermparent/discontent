/*
 * Publishes a site's built `out/` to Cloudflare Pages, live. Each site has a
 * `scripts/deploy-pages.mjs` that says who it is and calls `deployPages`; its
 * editor's Export page runs that for the Deploy button.
 *
 *   node scripts/deploy-pages.mjs             publish
 *   node scripts/deploy-pages.mjs --check     look `out/` over; sends nothing
 *   node scripts/deploy-pages.mjs --account   say which account and project a
 *                                             deploy would use; changes nothing
 *   node scripts/deploy-pages.mjs --create    make the project, once
 *   node scripts/deploy-pages.mjs --login <domain> <project>
 *                                             sign in for this site, once
 *
 * Where it goes is written down, never guessed: the account and the project
 * come from a file outside the repository (the site's `doc`), and the
 * credential is this site's own, a sign-in kept beside that file or a token
 * in it. Without them nothing runs. The machine's usual `wrangler login` and
 * its `CLOUDFLARE_*` variables are neither used nor changed.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * @typedef {object} PagesSite
 * @property {string} root The export package: it holds `out/` and wrangler.
 * @property {string} configName The settings' folder under `~/.config`.
 * @property {string} configEnv The variable that names another settings file.
 * @property {string} doc The guide a missing settings file points to.
 * @property {string} noAddress What a build with no site address goes without.
 * @property {{ configName: string, configEnv: string }[]} [others] Sites
 *   whose Pages project this one must never publish over.
 */

const API = "https://api.cloudflare.com/client/v4";
/** All a sign-in for this site may do: see the account and domain, publish. */
const LOGIN_SCOPES = ["account:read", "user:read", "zone:read", "pages:write"];
/** The production branch the project is created with, so a deploy is live. */
const PRODUCTION_BRANCH = "main";
/** Pages' limits: files a site on the free plan, and bytes a file. */
export const MAX_FILES = 20_000;
export const MAX_BYTES = 25 * 1024 * 1024;
/** The recipe editor's `testBuild.ts` marker: a Playwright build is never published. */
const TEST_BUILD_MARKER = ".playwright-export";

/** An address on the machine that built it, which no visitor can open. */
const LOCAL_ADDRESS =
  /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?![\w.-])/i;

/** The site address baked into a build (Settings › Export), if there is one. */
export function bakedAddress(out) {
  const home = readFileSync(join(out, "index.html"), "utf8");
  return /<link rel="canonical" href="([^"]+)"/.exec(home)?.[1];
}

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
  const local = [];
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
      if (/\.(?:html|xml)$/.test(name)) {
        if (LOCAL_ADDRESS.test(readFileSync(path, "utf8"))) {
          local.push(relative(out, path));
        }
      }
    }
  };
  walk(out);
  if (local.length > 0) {
    problems.push(
      `${local[0]}${local.length > 1 ? ` and ${local.length - 1} more` : ""} ` +
        "has an address on this machine (localhost). Set the site address on " +
        "Settings › Export, then Build again.",
    );
  }
  if (files > maxFiles) {
    problems.push(`${files} files; Pages takes ${maxFiles} on the free plan.`);
  }
  return { files, problems };
}

/** Where a site's deploy settings are read from. */
export function configPath({ configName, configEnv }, env = process.env) {
  return env[configEnv] || join(homedir(), ".config", configName, "pages.env");
}

/** The home folder of this site's own sign-in, beside the settings file. */
export function loginHome(file) {
  return join(dirname(file), "cloudflare-login");
}

function hasLogin(file) {
  return existsSync(
    join(loginHome(file), ".config", ".wrangler", "config", "default.toml"),
  );
}

/** The deploy settings, or why they can't be used. Never prints a value. */
export function readConfig(file, doc = "the site's deploy guide") {
  if (!existsSync(file)) {
    return { problems: [`${file} is missing. See ${doc}.`] };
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
  for (const key of ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_PAGES_PROJECT"]) {
    if (!values[key]) problems.push(`${file} has no ${key}.`);
  }
  if (!values.CLOUDFLARE_API_TOKEN && !hasLogin(file)) {
    problems.push("Not signed in for this site. Run this with --login.");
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
 * Why `project` can't be this site's: another site's settings name it, so a
 * deploy would put this site where that one is.
 */
export function takenProject(project, others = []) {
  for (const other of others) {
    const file = configPath(other);
    if (project && existsSync(file) && readConfig(file).project === project) {
      return [
        `The Pages project ${project} is another site's (${file}). ` +
          "This site needs a project of its own.",
      ];
    }
  }
  return [];
}

function cloudflare(token, request) {
  return async (path) => {
    const response = await request(`${API}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await response.json().catch(() => ({}));
    return { ok: response.ok && body.success === true, ...body };
  };
}

/**
 * Asks Cloudflare what the credential can reach, before anything is made or
 * sent. It must work for the account in the file. A token must work for no
 * other one; a sign-in reaches all its person's accounts, so any others are
 * counted, and wrangler is held to the one in the file.
 */
export async function checkAccount(
  { accountId, token, project, signedIn = false },
  request = fetch,
) {
  const get = cloudflare(token, request);
  const account = `the account ending ${accountId.slice(-4)}`;
  const projects = await get(`/accounts/${accountId}/pages/projects`);
  if (!projects.ok) {
    const what = signedIn ? "sign-in" : "token";
    return { problems: [`Cloudflare refused the ${what} for ${account}.`] };
  }
  const reachable = await get("/accounts");
  const accounts = reachable.ok ? (reachable.result ?? []) : [];
  const others = accounts.filter(({ id }) => id !== accountId).length;
  if (others > 0 && !signedIn) {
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
    name: accounts.find(({ id }) => id === accountId)?.name,
    others,
    exists: found.ok,
    address: found.result?.subdomain,
    problems: [],
  };
}

/** The one account that holds `domain`, among those the token can see. */
export async function accountOf(domain, token, request = fetch) {
  const zones = await cloudflare(
    token,
    request,
  )(`/zones?name=${encodeURIComponent(domain)}`);
  const ids = (zones.ok ? zones.result : []).map(({ account }) => account.id);
  return new Set(ids).size === 1 ? ids[0] : undefined;
}

/**
 * The environment wrangler runs in: this file's account and credential, and a
 * home of its own, so it finds no login, saved account or `.env` of the
 * machine's. The system keyring is off because it is shared by every home.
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
    CLOUDFLARE_AUTH_USE_KEYRING: "false",
    ...(accountId ? { CLOUDFLARE_ACCOUNT_ID: accountId } : {}),
    ...(token ? { CLOUDFLARE_API_TOKEN: token } : {}),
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

/*
 * `--browser=false`: it prints the address instead of opening it, so the
 * window it is opened in can be chosen.
 */
export function loginArgs() {
  return ["login", "--browser=false", "--scopes", ...LOGIN_SCOPES];
}

/**
 * Runs the export's own wrangler in `config.home`, the sign-in's folder, or
 * with a token in an empty one made for the run. `quiet` returns what it
 * printed.
 */
function runWrangler(root, args, config, { quiet = false } = {}) {
  const home = config.home ?? mkdtempSync(join(tmpdir(), "pages-deploy-"));
  try {
    const { status, error, stdout } = spawnSync(
      join(root, "node_modules", ".bin", "wrangler"),
      args,
      {
        cwd: home,
        encoding: "utf8",
        stdio: quiet ? ["ignore", "pipe", "ignore"] : "inherit",
        env: wranglerEnv(config, home),
      },
    );
    if (error) console.error(error.message);
    return { status: status ?? 1, stdout };
  } finally {
    if (!config.home) rmSync(home, { recursive: true, force: true });
  }
}

/** The sign-in's current token, renewed by wrangler when it has run out. */
function signInToken(root, home) {
  const { stdout } = runWrangler(
    root,
    ["auth", "token", "--json"],
    { home },
    {
      quiet: true,
    },
  );
  try {
    const { type, token } = JSON.parse(stdout);
    return type === "oauth" ? token : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `--login`: signs in to a folder of this site's own, finds the account that
 * holds the domain and writes it down. A sign-in that can't see the domain is
 * signed out again and nothing is kept.
 */
export async function signIn(
  { file, domain, project },
  { run, tokenOf, request = fetch },
) {
  if (!domain || !/^[a-z0-9][a-z0-9-]*$/.test(project ?? "")) {
    return ["Use: --login <domain> <project>"];
  }
  const written = existsSync(file) ? readConfig(file) : undefined;
  const home = loginHome(file);
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (run(loginArgs(), { home }).status !== 0) return ["Not signed in."];
  const token = tokenOf(home);
  const accountId = token && (await accountOf(domain, token, request));
  if (!accountId || (written && written.accountId !== accountId)) {
    run(["logout"], { home });
    rmSync(home, { recursive: true, force: true });
    return [
      accountId
        ? `${file} names another account than the one with ${domain}.`
        : `This sign-in's accounts don't hold ${domain}.`,
      "Signed out again.",
    ];
  }
  if (!written) {
    writeFileSync(
      file,
      `CLOUDFLARE_ACCOUNT_ID=${accountId}\nCLOUDFLARE_PAGES_PROJECT=${project}\n`,
      { mode: 0o600 },
    );
  }
  return [];
}

function refuse(problems) {
  console.error(["Nothing was sent:", ...problems].join("\n- "));
  return 1;
}

/** Does what `flags` ask for one site; the exit code. */
async function deployPages(site, flags) {
  const { root, doc, noAddress, others } = site;
  const run = (args, config) => runWrangler(root, args, config);
  const out = join(root, "out");
  const wantsLogin = flags[0] === "--login";
  const wantsAccount = wantsLogin || flags.includes("--account");
  const wantsCreate = flags.includes("--create");

  if (!wantsAccount && !wantsCreate) {
    const { files, problems } = checkBuild(out);
    if (problems.length > 0) return refuse(problems);
    console.log(`${files} of ${MAX_FILES} files Pages takes.`);
    const address = bakedAddress(out);
    console.log(
      address
        ? `Site address in the pages: ${address}`
        : `No site address in the pages, so ${noAddress}. ` +
            "Set it on Settings › Export, then Build again.",
    );
    if (flags.includes("--check")) return 0;
  }

  const file = configPath(site);
  const tokenOf = (home) => signInToken(root, home);
  if (wantsLogin) {
    const [, domain, project] = flags;
    const taken = takenProject(project, others);
    if (taken.length > 0) return refuse(taken);
    const problems = await signIn({ file, domain, project }, { run, tokenOf });
    if (problems.length > 0) return refuse(problems);
  }
  const config = readConfig(file, doc);
  if (config.problems.length > 0) return refuse(config.problems);
  const taken = takenProject(config.project, others);
  if (taken.length > 0) return refuse(taken);
  const signedIn = !config.token;
  if (signedIn) config.home = loginHome(file);
  const token = config.token ?? tokenOf(config.home);
  if (!token) return refuse(["The sign-in has run out. Run --login again."]);
  const account = await checkAccount({ ...config, token, signedIn });
  if (account.problems.length > 0) return refuse(account.problems);
  console.log(
    `Cloudflare account: ${account.name ?? "(name not shown)"}, ID ending ` +
      `${config.accountId.slice(-4)}.`,
  );
  if (account.others > 0) {
    console.log(`The sign-in also reaches ${account.others} more, not used.`);
  }
  console.log(
    `Pages project: ${config.project}, ` +
      `${account.exists ? `at ${account.address}` : "not made yet"}.`,
  );
  if (wantsAccount) return 0;
  if (wantsCreate) {
    if (account.exists) return 0;
    return run(createArgs(config.project), config).status;
  }
  if (!account.exists) {
    return refuse([`Make the project first: --create.`]);
  }
  return run(deployArgs(out, config.project), config).status;
}

/**
 * Runs a site's deploy script, when `script` (its `import.meta.url`) is what
 * node was started with and not a test's import.
 *
 * @param {string} script
 * @param {PagesSite} site
 */
export async function runDeployScript(script, site) {
  if (script !== pathToFileURL(process.argv[1] ?? "").href) return;
  process.exitCode = await deployPages(site, process.argv.slice(2)).catch(
    (error) => {
      console.error(`Nothing was sent: ${error.message}`);
      return 1;
    },
  );
}
