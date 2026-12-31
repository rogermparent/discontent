// @vitest-environment node
//
// The private copy of a site's history: where it may go, what is sent, and
// what the page says when it doesn't arrive. Folders and a loopback server
// only; nothing leaves this computer.

import { execFileSync } from "node:child_process";
import { createReadStream, readFileSync } from "node:fs";
import { createServer, type RequestListener, type Server } from "node:http";
import { createServer as createSecureServer } from "node:https";
import { connect, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtemp, outputFile, pathExists, readdir, remove, rm } from "fs-extra";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  askAsStranger,
  backUp,
  backUpWaiting,
  keepOutsideChanges,
  parseBackupPlace,
  readHistoryState,
  setBackup,
  startBackupWatch,
  startHistory,
  stopBackup,
} from "@discontent/cms/git/keepHistory";

let root: string;
let content: string;
const servers: Server[] = [];

const place = (...parts: string[]) => join(root, ...parts);
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const state = async () => (await readHistoryState(content)).backup;

async function save(words: string) {
  await outputFile(join(content, "page.json"), words);
  await keepOutsideChanges(content, { ignore: "/index\n" });
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "site-backup-"));
  content = place("content");
  vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  await outputFile(join(content, "page.json"), "one");
  await startHistory(content, { ignore: "/index\n", committer: "Test" });
});

afterEach(async () => {
  for (const server of servers.splice(0)) server.close();
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe("where a backup may go", () => {
  const parse = (typed: string) => parseBackupPlace(typed, "/srv/site");

  it.each([
    ["/mnt/disk/site", { type: "folder", address: "/mnt/disk/site" }],
    [
      " git@github.com:me/copy.git ",
      {
        type: "host",
        address: "git@github.com:me/copy.git",
        ssh: { user: "git", host: "github.com", repo: "me/copy.git" },
      },
    ],
    [
      "ssh://git@host.test:2222/me/copy",
      {
        type: "host",
        address: "ssh://git@host.test:2222/me/copy",
        ssh: { user: "git", host: "host.test", port: "2222", repo: "me/copy" },
      },
    ],
    [
      "me@box:copies/site.git",
      {
        type: "host",
        address: "me@box:copies/site.git",
        ssh: { user: "me", host: "box", repo: "copies/site.git" },
      },
    ],
    [
      "https://host.test/me/copy.git",
      {
        type: "host",
        address: "https://host.test/me/copy.git",
        web: "https://host.test/me/copy.git",
      },
    ],
  ])("takes %s", (typed, expected) => {
    expect(parse(typed)).toEqual(expected);
  });

  it.each([
    "",
    "backup",
    "--upload-pack=touch /tmp/x",
    "ext::sh -c touch% /tmp/x",
    "file:///mnt/disk",
    "http://host.test/me/copy",
    "https://me:secret@host.test/me/copy",
    "https://host.test/",
    "me@-oProxyCommand=x:copy",
    "me@box:-x",
    "/srv/site",
    "/srv/site/copy",
    "/srv",
  ])("refuses %s", (typed) => {
    expect(() => parse(typed)).toThrow();
  });
});

describe("the copy", () => {
  it("is made in a new folder, then sent only what is new", async () => {
    await setBackup(content, place("copy"));
    expect(await state()).toMatchObject({
      address: place("copy"),
      waiting: 0,
      sameDisk: true,
      sentAt: expect.any(Number),
    });
    expect(git(place("copy"), "show", "main:page.json")).toBe("one");

    await save("two");
    expect(await state()).toMatchObject({ waiting: 1 });
    expect(await backUpWaiting(content)).toBe(true);
    expect(git(place("copy"), "show", "main:page.json")).toBe("two");
    expect(await backUpWaiting(content)).toBe(false);

    /* And it is a whole site again from the copy alone. */
    git(root, "clone", "-q", place("copy"), place("again"));
    expect(await readdir(place("again"))).toEqual(
      expect.arrayContaining([".gitignore", "page.json"]),
    );
  });

  it("goes by itself while the site runs", async () => {
    await setBackup(content, place("copy"));
    await save("two");
    const stop = startBackupWatch(() => content, 20);
    try {
      await vi.waitFor(
        () => expect(git(place("copy"), "show", "main:page.json")).toBe("two"),
        { timeout: 5_000 },
      );
    } finally {
      stop();
      /* After whatever a last turn began. */
      await backUp(content);
    }
  });

  it("doesn't make up a disk that isn't connected", async () => {
    await expect(setBackup(content, place("disk", "copy"))).rejects.toThrow(
      "Is the disk connected?",
    );
    expect(await pathExists(place("disk"))).toBe(false);
    expect(await state()).toBeUndefined();

    await setBackup(content, place("copy"));
    await save("two");
    await remove(place("copy"));
    await expect(backUp(content)).rejects.toThrow("Is the disk connected?");
    expect(await pathExists(place("copy"))).toBe(false);
    expect(await state()).toMatchObject({
      waiting: 1,
      problem: expect.stringContaining("disk"),
    });
  });

  it("leaves a folder, or a copy, with other things in it alone", async () => {
    await outputFile(place("photos", "a.jpg"), "a");
    await expect(setBackup(content, place("photos"))).rejects.toThrow(
      "other things in it",
    );
    expect(await readdir(place("photos"))).toEqual(["a.jpg"]);

    await outputFile(place("other", "page.json"), "theirs");
    await startHistory(place("other"), { ignore: "", committer: "Test" });
    await setBackup(place("other"), place("copy"));
    await expect(setBackup(content, place("copy"))).rejects.toThrow(
      "already holds something else",
    );
    expect(git(place("copy"), "show", "main:page.json")).toBe("theirs");
    expect(await state()).toBeUndefined();
  });

  it("keeps the old place when a new one takes no copy, and can stop", async () => {
    await setBackup(content, place("copy"));
    const before = await state();
    await outputFile(place("photos", "a.jpg"), "a");
    await expect(setBackup(content, place("photos"))).rejects.toThrow();
    expect(await state()).toEqual(before);
    await stopBackup(content);
    expect(await state()).toBeUndefined();
    expect(git(place("copy"), "show", "main:page.json")).toBe("one");
  });
});

describe("the sign-in files", () => {
  const HASH = "$2b$10$notarealhash";
  const everything = (repository: string) =>
    git(repository, "log", "--all", "-p", "--format=");

  it("stay out of a folder that was a repository already", async () => {
    const old = place("old");
    await outputFile(join(old, "page.json"), "one");
    git(old, "init", "-q", "-b", "main");
    git(old, "config", "user.name", "Me");
    git(old, "config", "user.email", "me@test.local");
    git(old, "add", ".");
    git(old, "commit", "-qm", "By hand");
    await outputFile(join(old, "users", "me@test.local"), HASH);
    await outputFile(join(old, "index", "data.mdb"), "derived");
    await outputFile(join(old, "page.json"), "two");
    /* Even where the folder's own rules would let them in. */
    await outputFile(join(old, ".gitignore"), "/users\n!/users\n");

    await keepOutsideChanges(old, { ignore: "/index\n" });
    await setBackup(old, place("copy"));
    expect(git(place("copy"), "ls-tree", "-r", "--name-only", "main")).toBe(
      ".gitignore\npage.json",
    );
    expect(git(place("copy"), "show", "main:page.json")).toBe("two");
    expect(everything(old)).not.toContain(HASH);
    /* Nothing left to add, and still not them. */
    await keepOutsideChanges(old, { ignore: "/index\n" });
    expect(await readHistoryState(old)).toMatchObject({ outside: 0 });
    expect(everything(old)).not.toContain(HASH);
  });

  it("stop every copy while any save holds them", async () => {
    await setBackup(content, place("copy"));
    await outputFile(join(content, "users", "me@test.local"), HASH);
    git(content, "config", "user.name", "Me");
    git(content, "config", "user.email", "me@test.local");
    git(content, "add", "-f", "users");
    git(content, "commit", "-qm", "By hand");
    await expect(backUpWaiting(content)).rejects.toThrow("sign-in files");
    expect(everything(place("copy"))).not.toContain(HASH);

    /* Deleted since, they are still in the save that had them. */
    git(content, "rm", "-q", "-r", "users");
    git(content, "commit", "-qm", "Taken out");
    await expect(backUp(content)).rejects.toThrow("sign-in files");
    await expect(setBackup(content, place("other"))).rejects.toThrow(
      "sign-in files",
    );
    expect(everything(place("copy"))).not.toContain(HASH);
    expect(await state()).toMatchObject({ address: place("copy") });
  });
});

it("leaves a remote the owner already named backup alone", async () => {
  git(content, "remote", "add", "backup", place("theirs"));
  await save("two");
  expect(await state()).toBeUndefined();
  expect(await backUpWaiting(content)).toBe(false);
  await setBackup(content, place("copy"));
  await stopBackup(content);
  expect(git(content, "remote", "get-url", "backup")).toBe(place("theirs"));
});

const listen = async (server: Server) => {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
};

describe("what a stranger is told", () => {
  /** A repository served as plain files, as a public host would. */
  const files: RequestListener = (request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://x");
    createReadStream(join(root, pathname))
      .on("error", () => response.writeHead(404).end())
      .pipe(response);
  };
  const says =
    (status: number, headers = {}): RequestListener =>
    (_request, response) =>
      void response.writeHead(status, headers).end();
  const ask = async (listener: RequestListener) =>
    askAsStranger(
      content,
      `http://127.0.0.1:${await listen(createServer(listener))}/public.git`,
    );

  it("is only a refusal when the host asks who they are", async () => {
    git(root, "clone", "-q", "--bare", content, place("public.git"));
    git(place("public.git"), "update-server-info");
    expect(await ask(files)).toBe("open");
    const basic = { "WWW-Authenticate": 'Basic realm="x"' };
    expect(await ask(says(401, basic))).toBe("refused");
    for (const status of [403, 404, 429, 500, 503]) {
      expect(await ask(says(status))).toBe("unknown");
    }
    expect(await askAsStranger(content, "http://127.0.0.1:1/x.git")).toBe(
      "unknown",
    );
    /* A proxy that wants a name says nothing about the repository. */
    const port = await listen(
      createServer(says(407, { "Proxy-Authenticate": 'Basic realm="x"' })),
    );
    vi.stubEnv("no_proxy", "");
    vi.stubEnv("NO_PROXY", "");
    git(content, "config", "http.proxy", `http://127.0.0.1:${port}`);
    expect(await askAsStranger(content, "http://host.test/x.git")).toBe(
      "unknown",
    );
  });
});

describe("a host reached by ssh", () => {
  const typed = "git@github-me:me/copy.git";
  let asked: string[];

  /**
   * An ssh where "github-me" is this computer's own name for `real`, and any
   * send lands in the folder `there`. No key, no network.
   */
  async function standIn(real: string) {
    git(root, "init", "-q", "--bare", "-b", "main", "there");
    await outputFile(
      place("ssh.sh"),
      `for last; do :; done
case " $* " in
  *" -G "*) echo "user git"; echo "hostname ${real}" ;;
  *) exec git-receive-pack '${place("there")}' ;;
esac
`,
    );
    vi.stubEnv("GIT_SSH_COMMAND", `sh '${place("ssh.sh")}'`);
    vi.stubEnv("GIT_SSH_VARIANT", "ssh");
  }

  /** The internet, as a proxy: every https host is `listener`. */
  async function internet(listener: RequestListener) {
    execFileSync(
      "openssl",
      [
        ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2"],
        ...["-subj", "/CN=github.com"],
        ...["-addext", "subjectAltName=DNS:github.com"],
        ...["-keyout", place("key.pem"), "-out", place("cert.pem")],
      ],
      { stdio: "ignore" },
    );
    const web = await listen(
      createSecureServer(
        {
          key: readFileSync(place("key.pem")),
          cert: readFileSync(place("cert.pem")),
        },
        listener,
      ),
    );
    const proxy = createServer();
    proxy.on("connect", (request, socket) => {
      asked.push(request.url ?? "");
      const through = connect(web, "127.0.0.1", () => {
        socket.write("HTTP/1.1 200 OK\r\n\r\n");
        through.pipe(socket).pipe(through);
      });
      through.on("error", () => socket.destroy());
      socket.on("error", () => through.destroy());
    });
    vi.stubEnv("no_proxy", "");
    vi.stubEnv("NO_PROXY", "");
    git(
      content,
      "config",
      "http.proxy",
      `http://127.0.0.1:${await listen(proxy)}`,
    );
    vi.stubEnv("GIT_SSL_CAINFO", undefined);
    git(content, "config", "http.sslCAInfo", place("cert.pem"));
  }
  /** A port of this machine's that nothing listens on. */
  async function shut() {
    const server = createServer();
    const port = await listen(server);
    await new Promise((done) => server.close(done));
    return port;
  }
  const arrived = () => git(place("there"), "for-each-ref").length > 0;

  beforeEach(() => {
    asked = [];
  });

  it("is asked for at its real name, and sent to once it says no", async () => {
    await standIn("ssh.github.com");
    await internet((_request, response) => {
      response.writeHead(401, { "WWW-Authenticate": 'Basic realm="x"' }).end();
    });
    await setBackup(content, typed);
    expect(asked[0]).toBe("github.com:443");
    expect(git(place("there"), "show", "main:page.json")).toBe("one");
    expect(await state()).toMatchObject({ address: typed, waiting: 0 });
  });

  it("gets nothing when a stranger can read it, now or later", async () => {
    let open = true;
    await standIn("github.com");
    git(root, "clone", "-q", "--bare", content, place("public.git"));
    git(place("public.git"), "update-server-info");
    await internet((request, response) => {
      if (!open) {
        response
          .writeHead(401, { "WWW-Authenticate": 'Basic realm="x"' })
          .end();
        return;
      }
      const { pathname } = new URL(request.url ?? "/", "http://x");
      createReadStream(place(pathname.replace("/me/copy.git", "public.git")))
        .on("error", () => response.writeHead(404).end())
        .pipe(response);
    });
    await expect(setBackup(content, typed)).rejects.toThrow("Anyone can read");
    expect(arrived()).toBe(false);
    expect(await state()).toBeUndefined();

    open = false;
    await setBackup(content, typed);
    open = true;
    await save("private words");
    await expect(backUpWaiting(content)).rejects.toThrow("Anyone can read");
    expect(git(place("there"), "show", "main:page.json")).toBe("one");
  });

  it("gets nothing when there is no way to ask", async () => {
    await standIn("nowhere.invalid");
    /* A way out that is shut: looking the name up took a slow machine 5 s. */
    vi.stubEnv("no_proxy", "");
    vi.stubEnv("NO_PROXY", "");
    git(content, "config", "http.proxy", `http://127.0.0.1:${await shut()}`);
    await expect(setBackup(content, typed)).rejects.toThrow(
      "no way to make sure",
    );
    expect(arrived()).toBe(false);
    expect(await state()).toBeUndefined();
    /* Nor when git's own settings send the copy somewhere else. */
    git(content, "config", `url.${typed}.insteadOf`, "https://safe.test/x");
    await expect(setBackup(content, "https://safe.test/x")).rejects.toThrow(
      "no way to make sure",
    );
    expect(arrived()).toBe(false);
  });
});
