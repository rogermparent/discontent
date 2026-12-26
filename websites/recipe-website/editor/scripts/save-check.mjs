/*
 * Does saving a recipe work in this build? Run it after an update, in place of
 * trying a save by hand:
 *
 *   node scripts/save-check.mjs [--recipes <folder>] [--editor <folder>] [--keep]
 *
 * It copies a few recipes and the build to a temporary folder, with one recipe
 * of its own that fills in every field. It starts that build there on a spare
 * port with a sign-in made for the copy, signs in, opens each recipe's edit
 * page, saves a change, and reads it back from the app, the file and the copy's
 * git history. Then it stops that server and removes the folder. Exits 1,
 * naming the step, when any of it fails, and 2 when it could not get as far as
 * starting the build, which says nothing about saving.
 *
 * - `--recipes`: a content folder to copy up to four recipes from, read and
 *   never written. Without it, this repository's test recipes; an image has none,
 *   and the check's own recipe is then the only one.
 * - `--editor`: the editor folder whose `.next` to check (this one).
 * - `--keep`: leave the temporary folder, and say where it is.
 *
 * **It touches nothing but its own copy.** The server gets a home, settings,
 * jobs and content folder in the copy and no variable of this shell but `PATH`
 * and the locale, so it knows no real folder, sign-in, mirror, model or key.
 * The build is copied too: `next start` writes the pages it draws into `.next`,
 * where the running editor would serve them. Nothing here takes a folder to
 * write to, and it stops before signing in unless the server shows a recipe
 * that is only in the copy.
 *
 * It prints no recipe's name, no password and no key.
 *
 * Plain JavaScript on what the editor itself needs, so it runs in the Pi's
 * image too. It has no browser: it sends what the edit page's form holds the
 * way the page's Save does. The Playwright suite presses the button.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { constants, existsSync } from "node:fs";
import {
  access,
  copyFile,
  cp,
  mkdir,
  readFile,
  readdir,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  fieldsApart,
  makeCopy,
  pageText,
  pickRecipes,
  readForm,
} from "./saveCheck.mjs";

const EMAIL = "save-check@example.invalid";
const COPIED_RECIPES = 4;
/* A Pi reading from its card takes most of these; a desktop a few seconds. */
const START_MS = 180_000;
const LISTS_MS = 60_000;
const REQUEST_MS = 60_000;

const here = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { values: options } = parseArgs({
  options: {
    recipes: { type: "string" },
    editor: { type: "string", default: here },
    keep: { type: "boolean", default: false },
  },
});
const editor = resolve(options.editor);
const testRecipes = join(
  here,
  "playwright/fixtures/test-content/year-in-kitchen",
);
const recipesFrom = resolve(options.recipes ?? testRecipes);
const fromEditor = createRequire(join(editor, "package.json"));

let step = "getting ready";
/* Until the build is started, what goes wrong is the check's, not the build's. */
let tried = false;
const ok = (what) => console.log(`ok      ${what}`);
const exists = (path) =>
  access(path).then(
    () => true,
    () => false,
  );
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));

/* --- the copy ------------------------------------------------------------ */

/** The build and what `next start` needs beside it, at the same places. */
async function copyBuild(copy) {
  const workspace = resolve(editor, "../../..");
  const at = (path) => join("app", relative(workspace, path));
  const target = await copy.folder(at(editor));
  const skipped = ["cache", "dev"].map((name) => join(editor, ".next", name));
  const copyNext = () =>
    cp(join(editor, ".next"), join(target, ".next"), {
      recursive: true,
      /* Shares the files' space where the disk can. */
      mode: constants.COPYFILE_FICLONE,
      /* Links to the libraries, kept as they are written. */
      verbatimSymlinks: true,
      filter: (source) => !skipped.includes(source),
    });
  /* The running editor may replace a page it keeps there mid-copy. */
  await copyNext().catch(copyNext);
  for (const file of ["package.json", "next.config.mjs"]) {
    await copyFile(join(editor, file), join(target, file));
  }
  /* Only read: the libraries, the static files and the shared packages. */
  for (const folder of [
    join(workspace, "node_modules"),
    join(workspace, "packages"),
    join(editor, "../common"),
    join(editor, "node_modules"),
    join(editor, "public"),
  ]) {
    await symlink(folder, await copy.inside(at(folder)));
  }
  return target;
}

/**
 * A recipe only this copy has: what tells its server from any other. It fills
 * in everything a recipe can hold, so a save that drops any of it is caught
 * whatever the copied recipes happen to use.
 */
function ownRecipe() {
  const word = `check${randomBytes(6).toString("hex")}`;
  return {
    slug: `save-${word}`,
    word,
    record: {
      name: `Save ${word}`,
      description: `A recipe for ${word}.`,
      video: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
      ingredients: [
        { ingredient: `<Multiplyable baseNumber="2" /> cups flour` },
        {
          ingredient: `<Multiplyable baseNumber="1/2" /> cup raspberry jam`,
          fills: [{ name: "jam", words: "raspberry" }],
        },
        { ingredient: "For the bagels", type: "heading", choice: "Then make" },
        { ingredient: `<Multiplyable baseNumber="1" /> tsp poppy seeds` },
      ],
      instructions: [
        { name: "Mix", text: "Mix the flour and jam.", uses: ["flour"] },
        {
          name: "Bagels",
          choice: "Then make",
          recipeYield: "8 bagels",
          cookTime: 20,
          instructions: [{ text: "Shape, seed and bake." }],
        },
        {
          name: "Rolls",
          choice: "Then make",
          instructions: [{ name: "Shape", text: "Shape and bake." }],
        },
      ],
      tags: ["save-check"],
      source: {
        url: "https://example.invalid/bagels",
        name: "Example",
        author: "A. Baker",
      },
      drink: { method: "stir", glass: "Coupe", ice: "None", garnish: "Lemon" },
      notes: ["Keeps for a day.", "Freezes well.\n\nThaw overnight."],
      nutrition: {
        source: "page",
        perServing: { kcal: 210, protein: 6 },
        servingSize: "1 bagel",
        readAt: Date.now(),
      },
      formerSlugs: [`old-${word}`],
      date: Date.now(),
      prepTime: 5,
      cookTime: 20,
      totalTime: 25,
      recipeYield: "4 servings",
    },
  };
}

async function copyRecipes(copy, own) {
  const content = await copy.folder("content");
  const data = join(recipesFrom, "recipes/data");
  const found = [];
  for (const slug of (await exists(data)) ? (await readdir(data)).sort() : []) {
    const record = await readJson(join(data, slug, "recipe.json")).catch(
      () => undefined,
    );
    if (record) found.push([slug, record]);
  }
  if (found.length === 0 && options.recipes) {
    throw new Error("the --recipes folder has no recipes/data to copy from");
  }
  const records = new Map(found);
  const slugs = pickRecipes(found, COPIED_RECIPES);
  for (const slug of slugs) {
    const { image } = records.get(slug);
    const photo = image && join("uploads/recipe", slug, "uploads", image);
    if (!photo || !(await exists(join(recipesFrom, photo)))) continue;
    await mkdir(dirname(await copy.inside("content", photo)), {
      recursive: true,
    });
    await copyFile(
      join(recipesFrom, photo),
      await copy.inside("content", photo),
    );
  }
  for (const [slug, record] of [
    [own.slug, own.record],
    ...slugs.map((slug) => [slug, records.get(slug)]),
  ]) {
    const folder = await copy.folder("content/recipes/data", slug);
    await writeFile(join(folder, "recipe.json"), JSON.stringify(record));
  }
  /* The tags' names, which an edit page offers. */
  const terms = "taxonomies/tag/data";
  if (await exists(join(recipesFrom, terms))) {
    await cp(join(recipesFrom, terms), await copy.folder("content", terms), {
      recursive: true,
      filter: (source) => !/\.[a-z]+$/.test(source) || source.endsWith(".json"),
    });
  }
  await writeFile(
    join(content, ".gitignore"),
    "*.mdb\n/transformed-images\n/.pagination-changes.json\n",
  );
  return { content, slugs: [own.slug, ...slugs] };
}

function git(content, env, ...args) {
  const { status, stdout, stderr } = spawnSync("git", args, {
    cwd: content,
    env,
    encoding: "utf8",
  });
  if (status !== 0) throw new Error(`git ${args[0]}: ${stderr.trim()}`);
  return stdout.trim();
}

/* --- the server ---------------------------------------------------------- */

async function sparePort() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.close();
  await once(server, "close");
  return port;
}

function startServer(folder, env, port) {
  const child = spawn(
    process.execPath,
    [
      fromEditor.resolve("next/dist/bin/next"),
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    {
      cwd: folder,
      env,
      /* A group of its own, so stopping it stops what it started. */
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let said = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (text) => (said = (said + text).slice(-20_000)));
  }
  const ended = once(child, "exit");
  ended.catch(() => undefined);
  const running = () => child.exitCode === null && child.signalCode === null;
  const signal = (name) => {
    try {
      process.kill(-child.pid, name);
    } catch {
      /* Gone already. */
    }
  };
  return {
    running,
    said: () => said,
    async stop() {
      if (!running()) return;
      signal("SIGTERM");
      const waited = new Promise((done) => setTimeout(done, 15_000).unref());
      await Promise.race([ended, waited]);
      if (running()) {
        signal("SIGKILL");
        await ended;
      }
    },
  };
}

/** Requests as one browser makes them: this server only, cookies kept. */
function browser(origin, server) {
  const { parse } = fromEditor("parse5");
  const cookies = new Map();
  async function request(path, init = {}) {
    if (!server.running()) throw new Error("the copy's server stopped");
    const response = await fetch(new URL(path, origin), {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_MS),
      headers: {
        ...init.headers,
        origin,
        cookie: [...cookies]
          .map(([name, value]) => `${name}=${value}`)
          .join("; "),
      },
    });
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line) ?? [];
      if (name) cookies.set(name, value);
    }
    return response;
  }
  return {
    request,
    async page(path) {
      const response = await request(path);
      const html = await response.text();
      if (response.status !== 200) {
        throw new Error(`the page answered ${response.status}`);
      }
      return parse(html);
    },
    signedIn: () => [...cookies.keys()].some((name) => /session/.test(name)),
  };
}

/* --- signing in and saving ----------------------------------------------- */

/** `/login`'s own form, posted as a browser posts it before its scripts run. */
async function signIn(web, password) {
  const path = "/login?redirectTo=%2F";
  const form = new FormData();
  const fields = readForm(await web.page(path), () => true);
  if (!fields?.some(([name]) => name === "password")) {
    throw new Error("the sign-in page has no password field");
  }
  for (const [name, value] of fields) {
    const typed = { email: EMAIL, password }[name];
    form.append(name, typed ?? value);
  }
  const response = await web.request(path, { method: "POST", body: form });
  if (response.status !== 303 || !web.signedIn()) {
    throw new Error(`the sign-in was not accepted (${response.status})`);
  }
}

/** The id this build gave the edit form's Save (`saveRecipe`). */
async function saveActionId(folder) {
  const { node } = await readJson(
    join(folder, ".next/server/server-reference-manifest.json"),
  );
  const [id] =
    Object.entries(node).find(
      ([, action]) =>
        action.exportedName === "saveRecipe" &&
        action.filename.endsWith("editor/controller/actions/index.ts"),
    ) ?? [];
  if (!id) throw new Error("this build has no saveRecipe action");
  return id;
}

const editForm = (document) =>
  readForm(document, (attribute) => attribute("id") === "recipe-form");

/**
 * Save, as the edit page does it: the page's own fields with a new description,
 * to the action its Save calls, in the encoding of the React that is in Next.
 */
async function save(web, { action, slug, date, description }) {
  const path = `/recipe/${slug}/edit`;
  const fields = editForm(await web.page(path));
  if (!fields) throw new Error("the edit page has no recipe form");
  if (!fields.some(([name]) => name === "description")) {
    throw new Error("the edit page's form has no description");
  }
  const form = new FormData();
  for (const [name, value] of fields) {
    form.append(name, name === "description" ? description : value);
  }
  const { encodeReply } = fromEditor(
    "next/dist/compiled/react-server-dom-turbopack/client.node",
  );
  const response = await web.request(path, {
    method: "POST",
    headers: { "next-action": action, accept: "text/x-component" },
    body: await encodeReply([date, slug, { message: "", errors: {} }, form]),
  });
  const landed = response.headers.get("x-action-redirect")?.split(";")[0];
  if (landed !== `/recipe/${slug}`) {
    const [, message] =
      /"message":"((?:[^"\\]|\\.)*)"/.exec(await response.text()) ?? [];
    throw new Error(
      `Save was refused (${response.status})${message ? `: ${message}` : ""}`,
    );
  }
}

/* --- all of it ------------------------------------------------------------ */

async function check(copy, serving) {
  step = "copying the recipes and the build";
  const own = ownRecipe();
  const { content, slugs } = await copyRecipes(copy, own);
  const folder = await copyBuild(copy);
  const action = await saveActionId(folder);

  /* All the server is told. `.env` files are not in the copy. */
  const env = {
    PATH: process.env.PATH,
    ...(process.env.LANG ? { LANG: process.env.LANG } : {}),
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    HOME: await copy.folder("home"),
    TMPDIR: await copy.folder("tmp"),
    CONTENT_DIRECTORY: content,
    SETTINGS_DIRECTORY: await copy.folder("settings"),
    RECIPE_JOBS_DIR: await copy.folder("jobs"),
    RECIPE_QUEUE_DIR: await copy.folder("jobs/queue"),
    RECIPE_BAR_HOST: "127.0.0.1",
    RECIPE_BAR_PORT: "0",
    RECIPE_EDITOR_BUILD_STAMP: "save-check",
    RECIPE_EDITOR_WHATS_NEW: "[]",
    /* The Pi's image says it is a mirror; the check runs as what it is. */
    ...(process.env.EDITOR_ROLE
      ? { EDITOR_ROLE: process.env.EDITOR_ROLE }
      : {}),
    GIT_CONFIG_NOSYSTEM: "1",
    AUTH_SECRET: randomBytes(32).toString("base64"),
  };
  const password = randomBytes(24).toString("base64url");
  const users = await copy.folder("content/users");
  await writeFile(
    join(users, EMAIL),
    JSON.stringify({
      email: EMAIL,
      password: await fromEditor("bcrypt").hash(password, 10),
    }),
    { mode: 0o600 },
  );
  git(content, env, "init", "-q", "-b", "main");
  git(content, env, "config", "user.name", "Save check");
  git(content, env, "config", "user.email", EMAIL);
  git(content, env, "add", "-A");
  git(content, env, "commit", "-q", "-m", "A copy to try a save on");
  ok(`copied ${slugs.length - 1} recipes, and added one of its own`);

  step = "starting the build on the copy";
  tried = true;
  const started = Date.now();
  const port = await sparePort();
  const server = startServer(folder, env, port);
  serving(server);
  const web = browser(`http://127.0.0.1:${port}`, server);
  async function until(limit, done, otherwise) {
    for (const from = Date.now(); !(await done());) {
      if (!server.running()) throw new Error("it stopped as it started");
      if (Date.now() - from > limit) throw new Error(otherwise);
      await new Promise((next) => setTimeout(next, 250));
    }
  }
  await until(
    START_MS,
    () =>
      web.request("/api/health").then(
        ({ status }) => status === 200,
        () => false,
      ),
    "it never answered",
  );
  /* It makes the lists its pages are drawn from as it starts, then this file. */
  await until(
    LISTS_MS,
    () => exists(join(content, ".git/discontent-index-version")),
    "it answers, but never made the lists of recipes",
  );
  ok(`the build starts, in ${((Date.now() - started) / 1000).toFixed(1)} s`);

  step = "making sure the server is the copy's";
  if (!pageText(await web.page(`/recipe/${own.slug}`)).includes(own.word)) {
    throw new Error("it doesn't show the recipe only the copy has");
  }
  const guest = await web.request(`/recipe/${own.slug}/edit`);
  if (!guest.headers.get("location")?.startsWith("/login")) {
    throw new Error("the edit page opened without a sign-in");
  }
  ok("it serves the copy, and asks for a sign-in to edit");

  step = "signing in";
  await signIn(web, password);
  ok("the copy's own sign-in works");

  for (const [index, slug] of slugs.entries()) {
    const which = `recipe ${index + 1} of ${slugs.length}`;
    const file = await copy.inside("content/recipes/data", slug, "recipe.json");
    const before = await readJson(file);
    const word = `saved${randomBytes(6).toString("hex")}`;
    const description = `Changed by the save check: ${word}.`;
    const head = git(content, env, "rev-parse", "HEAD");
    /* As it was, so a page kept from before the save would be found out. */
    await web.page(`/recipe/${slug}`);

    step = `saving ${which}`;
    await save(web, { action, slug, date: before.date, description });

    step = `reading ${which} back from the files`;
    const after = await readJson(file);
    if (after.description !== description) {
      throw new Error("the file doesn't have the change");
    }
    const others = fieldsApart(before, after).filter(
      (name) => name !== "description",
    );
    if (others.length > 0) {
      throw new Error(`the save also changed: ${others.join(", ")}`);
    }
    const commits = git(content, env, "rev-list", "--count", `${head}..HEAD`);
    const left = git(content, env, "status", "--porcelain");
    if (commits !== "1" || left) {
      throw new Error("the change is not in the copy's git history");
    }

    step = `reading ${which} back from the app`;
    /* First: opening the recipe's page would freshen the record it reads. */
    const item = await web.request(`/api/recipe/${slug}`);
    if ((await item.json()).description !== description) {
      throw new Error("the app's own record doesn't have the change");
    }
    if (!pageText(await web.page(`/recipe/${slug}`)).includes(word)) {
      throw new Error("the recipe's page doesn't show the change");
    }
    const form = editForm(await web.page(`/recipe/${slug}/edit`));
    if (!form?.some(([, value]) => value === description)) {
      throw new Error("the edit page doesn't have the change");
    }
    ok(`${which}: saved, and read back from the app, the file and git`);
  }
}

async function main() {
  if (!(await exists(join(editor, ".next/BUILD_ID")))) {
    throw new Error("there is no finished build there; build the editor first");
  }
  const copy = await makeCopy(tmpdir(), {
    apartFrom: [recipesFrom, editor].filter((folder) => existsSync(folder)),
  });
  let server;
  let ending;
  const end = () =>
    (ending ??= (async () => {
      await server?.stop();
      if (options.keep) console.log(`kept: ${copy.root}`);
      else await copy.remove();
    })());
  for (const [name, code] of [
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129],
  ]) {
    process.on(name, () => void end().finally(() => process.exit(code)));
  }
  try {
    await check(copy, (started) => (server = started));
  } catch (error) {
    const said = server?.said().trim().split("\n").slice(-15);
    if (said) console.error(said.map((line) => `  | ${line}`).join("\n"));
    throw error;
  } finally {
    await end();
  }
}

main().then(
  () => {
    console.log("\nSaving a recipe works in this build.");
    process.exit(0);
  },
  (error) => {
    console.error(`${tried ? "FAILED " : "NOT RUN"} ${step}: ${error.message}`);
    console.error(
      tried
        ? "\nSaving a recipe is not proven in this build."
        : "\nThe save check could not run, so it says nothing about this build.",
    );
    process.exit(tried ? 1 : 2);
  },
);
