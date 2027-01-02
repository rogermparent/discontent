/**
 * Two real editors on one machine: a workstation and its mirror, each a
 * server of its own (the production build) on a content repository of its
 * own, with its background work on, and everything they say to each other
 * going through links a test can cut.
 *
 * What is real: both servers, both repositories, git's own fetch and push,
 * the ping and its token. What stands in: the two links are TCP relays on
 * this machine, and git goes over `git daemon` where the real pair uses ssh,
 * so the look at the mirror's files over ssh (`mirrorDirtyFiles`) is not run.
 */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import {
  appendFile,
  copyFile,
  cp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { connect, createServer, type Server, type Socket } from "node:net";
import { join, relative, resolve } from "node:path";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { recipeContentTypes } from "../../controller/contentTypes";
import { addTokenToUser } from "../../src/users";
import { EDITOR_DIR } from "./workers";

/* --- a link that can be cut ---------------------------------------------- */

export interface Link {
  port: number;
  readonly up: boolean;
  /** Nothing gets through: what is under way breaks, and a new try is refused. */
  cut(): Promise<void>;
  mend(): Promise<void>;
  /** Cut by itself once this many more bytes have gone towards the far side. */
  cutAfter(bytes: number): void;
}

async function link(target: number): Promise<Link> {
  const sockets = new Set<Socket>();
  let left = Infinity;
  let server: Server;
  const open = async (port: number) => {
    server = createServer((near) => {
      const far = connect(target, "127.0.0.1");
      for (const socket of [near, far]) {
        sockets.add(socket);
        socket.on("error", () => undefined);
        socket.on("close", () => {
          sockets.delete(socket);
          near.destroy();
          far.destroy();
        });
      }
      near.on("data", (chunk) => {
        left -= chunk.length;
        if (left <= 0) void cut();
        else far.write(chunk);
      });
      far.pipe(near);
    });
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    return (server.address() as { port: number }).port;
  };
  const cut = async () => {
    left = Infinity;
    if (!server.listening) return;
    const closed = once(server, "close");
    server.close();
    for (const socket of sockets) socket.destroy();
    await closed;
  };
  const port = await open(0);
  return {
    port,
    get up() {
      return server.listening;
    },
    cut,
    mend: async () => {
      if (!server.listening) await open(port);
    },
    cutAfter: (bytes) => (left = bytes),
  };
}

async function sparePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as { port: number };
  server.close();
  await once(server, "close");
  return port;
}

/**
 * An app folder for one server: this build, by links, with a cache of its own.
 * Two servers in one folder share what Next keeps of a recipe under `.next`,
 * and each would then answer with the other's.
 */
async function appFolder(folder: string): Promise<string> {
  const workspace = resolve(EDITOR_DIR, "../../..");
  const inside = (path: string) => join(folder, relative(workspace, path));
  const app = inside(EDITOR_DIR);
  await mkdir(join(app, ".next/cache"), { recursive: true });
  const built = join(EDITOR_DIR, ".next");
  const linked = [
    ...["node_modules", "packages"].map((name) => join(workspace, name)),
    join(EDITOR_DIR, "../common"),
    ...["node_modules", "public"].map((name) => join(EDITOR_DIR, name)),
    ...(await readdir(built))
      .filter((name) => name !== "cache" && name !== "dev")
      .map((name) => join(built, name)),
  ];
  for (const path of linked) await symlink(path, inside(path));
  for (const file of ["package.json", "next.config.mjs"]) {
    await copyFile(join(EDITOR_DIR, file), join(app, file));
  }
  return app;
}

/* --- one editor ----------------------------------------------------------- */

export class Editor {
  url = "";
  private child?: ChildProcess;
  constructor(
    readonly content: string,
    readonly token: string,
    private readonly app: string,
    private readonly port: number,
    private readonly env: Record<string, string>,
    private readonly log: string,
  ) {
    this.url = `http://127.0.0.1:${port}`;
  }

  git(...args: string[]): string {
    return execFileSync("git", args, {
      cwd: this.content,
      encoding: "utf8",
    }).trim();
  }

  get head(): string {
    return this.git("rev-parse", "HEAD");
  }

  async start(): Promise<void> {
    const out = createWriteStream(this.log, { flags: "a" });
    this.child = spawn(
      process.execPath,
      [
        require.resolve("next/dist/bin/next", { paths: [EDITOR_DIR] }),
        "start",
        "-H",
        "127.0.0.1",
        "-p",
        String(this.port),
      ],
      {
        cwd: this.app,
        env: { ...process.env, ...this.env },
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    this.child.stdout!.pipe(out, { end: false });
    this.child.stderr!.pipe(out, { end: false });
    await until(
      `${this.url} answers`,
      async () =>
        (await fetch(`${this.url}/api/health`).catch(() => null))?.ok === true,
      60_000,
    );
  }

  /** As a computer's sleep looks to what runs on it: nothing runs for a while. */
  async sleepFor(ms: number, asleep?: () => Promise<unknown>): Promise<void> {
    this.signal("SIGSTOP");
    await asleep?.();
    await new Promise((done) => setTimeout(done, ms));
    this.signal("SIGCONT");
  }

  async stop(): Promise<void> {
    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode) return;
    const ended = once(child, "exit");
    this.signal("SIGTERM");
    const timer = setTimeout(() => this.signal("SIGKILL"), 10_000);
    await ended;
    clearTimeout(timer);
  }

  private signal(name: NodeJS.Signals) {
    try {
      process.kill(-this.child!.pid!, name);
    } catch {
      /* Gone already. */
    }
  }

  async api(method: string, path: string, body?: unknown): Promise<Response> {
    return fetch(`${this.url}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  /** Save a new recipe, as the app's own API does. */
  async create(
    name: string,
    more: Record<string, unknown> = {},
  ): Promise<void> {
    await mustBe(
      201,
      await this.api("POST", "/api/recipes", { name, ...more }),
    );
  }

  async edit(slug: string, change: Record<string, unknown>): Promise<void> {
    await mustBe(200, await this.api("PUT", `/api/recipe/${slug}`, change));
  }

  async remove(slug: string): Promise<void> {
    await mustBe(200, await this.api("DELETE", `/api/recipe/${slug}`));
  }

  /** The recipe as this editor answers for it, or `null` when it has none. */
  async recipe(slug: string): Promise<Record<string, unknown> | null> {
    const response = await this.api("GET", `/api/recipe/${slug}`);
    return response.ok
      ? ((await response.json()) as Record<string, unknown>)
      : null;
  }

  async said(): Promise<string> {
    return readFile(this.log, "utf8");
  }
}

async function mustBe(status: number, response: Response): Promise<void> {
  if (response.status !== status) {
    throw new Error(
      `${response.url} answered ${response.status}: ${await response.text()}`,
    );
  }
}

/** Wait for `check`, or say what didn't happen. */
export async function until(
  what: string,
  check: () => Promise<boolean> | boolean,
  timeoutMs = 30_000,
): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > end)
      throw new Error(`Not within ${timeoutMs} ms: ${what}`);
    await new Promise((done) => setTimeout(done, 100));
  }
}

/* --- the pair -------------------------------------------------------------- */

export interface Pair {
  desk: Editor;
  mirror: Editor;
  links: {
    /** What the workstation reaches the mirror by: git, and its editor. */
    gitToMirror: Link;
    httpToMirror: Link;
    /** What the mirror reaches the workstation by: its asks, and a Pull. */
    gitToDesk: Link;
    httpToDesk: Link;
  };
  cut(): Promise<void>;
  mend(): Promise<void>;
  inStep(): boolean;
  close(): Promise<void>;
}

export interface PairOptions {
  fixture?: string;
  env?: Record<string, string>;
}

/** Make both repositories and start both editors, in step. */
export async function twoEditors(
  folder: string,
  { fixture = "three-recipes", env = {} }: PairOptions = {},
): Promise<Pair> {
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  const fixtures = resolve(EDITOR_DIR, "playwright/fixtures");
  const at = (...path: string[]) => join(folder, ...path);
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, stdio: "pipe" });
  const identity = async (name: string) => {
    for (const [key, value] of [
      ["user.name", name],
      ["user.email", `${name}@example.invalid`],
      ["commit.gpgsign", "false"],
    ]) {
      git(at(name), "config", key, value);
    }
    await appendFile(at(name, ".git/info/exclude"), "/users\n");
    await cp(join(fixtures, "users"), at(name, "users"), { recursive: true });
  };

  await cp(join(fixtures, "test-content", fixture), at("desk"), {
    recursive: true,
  });
  git(at("desk"), "init", "-b", "main");
  await identity("desk");
  await writeFile(
    at("desk", ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  git(at("desk"), "add", ".");
  git(at("desk"), "commit", "-m", "Initial commit");
  git(folder, "clone", "-q", "desk", "pi");
  await identity("pi");
  git(at("pi"), "config", "receive.denyCurrentBranch", "updateInstead");

  const daemonPort = await sparePort();
  const daemon = spawn(
    "git",
    [
      "daemon",
      "--reuseaddr",
      "--listen=127.0.0.1",
      `--port=${daemonPort}`,
      `--base-path=${folder}`,
      "--export-all",
      "--enable=receive-pack",
      folder,
    ],
    { stdio: "ignore", detached: true },
  );
  const [deskPort, piPort] = [await sparePort(), await sparePort()];
  const links = {
    gitToMirror: await link(daemonPort),
    httpToMirror: await link(piPort),
    gitToDesk: await link(daemonPort),
    httpToDesk: await link(deskPort),
  };
  git(
    at("pi"),
    "remote",
    "set-url",
    "origin",
    `git://127.0.0.1:${links.gitToDesk.port}/desk`,
  );
  git(
    at("desk"),
    "remote",
    "add",
    "pi",
    `git://127.0.0.1:${links.gitToMirror.port}/pi`,
  );

  const token = (name: string) =>
    addTokenToUser(at(name), "admin@nextmail.com", "pair", { scope: "write" });
  const tokens = { desk: await token("desk"), pi: await token("pi") };
  await mkdir(at("desk-settings"));
  await writeFile(
    at("desk-settings/settings.json"),
    JSON.stringify({
      mirrors: ["pi"],
      mirrorUrls: { pi: `http://127.0.0.1:${links.httpToMirror.port}` },
    }),
  );
  const shared = (name: string) => ({
    TEST_MODE: "true",
    INSTANCE_EVENTS: "on",
    CONTENT_DIRECTORY: at(name),
    SETTINGS_DIRECTORY: at(`${name}-settings`),
    RECIPE_JOBS_DIR: at(`${name}-jobs`),
    RECIPE_QUEUE_DIR: at(`${name}-jobs/queue`),
    RECIPE_LLM_URL: "",
    RECIPE_LLM_API_KEY: "",
    RECIPE_LLM_CLAUDE_API_KEY: "",
    RECIPE_NOTIFY_URL: "",
    RECIPE_BAR_HOST: "127.0.0.1",
    RECIPE_BAR_PORT: "0",
    ...env,
  });
  const desk = new Editor(
    at("desk"),
    tokens.desk,
    await appFolder(at("desk-app")),
    deskPort,
    {
      ...shared("desk"),
      EDITOR_ROLE: "workstation",
      MIRROR_SYNC_TOKEN: tokens.pi,
    },
    at("desk.log"),
  );
  const mirror = new Editor(
    at("pi"),
    tokens.pi,
    await appFolder(at("pi-app")),
    piPort,
    {
      ...shared("pi"),
      EDITOR_ROLE: "mirror",
      WORKSTATION_URL: `http://127.0.0.1:${links.httpToDesk.port}`,
      WORKSTATION_SYNC_TOKEN: tokens.desk,
    },
    at("pi.log"),
  );
  const all = Object.values(links);
  const pair: Pair = {
    desk,
    mirror,
    links,
    cut: async () => void (await Promise.all(all.map((one) => one.cut()))),
    mend: async () => void (await Promise.all(all.map((one) => one.mend()))),
    inStep: () => desk.head === mirror.head,
    close: async () => {
      await Promise.all([desk.stop(), mirror.stop()]);
      await pair.cut();
      try {
        process.kill(-daemon.pid!, "SIGTERM");
      } catch {
        /* Gone already. */
      }
    },
  };
  try {
    await Promise.all([desk.start(), mirror.start()]);
  } catch (error) {
    await pair.close();
    throw error;
  }
  return pair;
}
