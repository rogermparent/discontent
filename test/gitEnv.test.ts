import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "fs/promises";
import { createRequire } from "module";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { simpleGit } from "simple-git";
import {
  contentGit,
  gitWithEnv,
  INHERITED_GIT_ENV,
  isGuardedGitEnv,
} from "@discontent/cms/git/client";
import { assertCommitIdentity } from "../websites/recipe-website/editor/controller/curation/author";

/*
 * Wave 2d. simple-git 4 strips every inherited `GIT_*` (and `EDITOR`,
 * `PAGER` …) from git's environment unless `allowEnvironment` names it, and
 * refuses an `.env()` carrying one it doesn't. `contentGit` names the ones we
 * rely on (`INHERITED_GIT_ENV`); `gitWithEnv` passes the process's
 * environment, less the guarded rest, plus what the caller adds.
 */

/** Sets `values` on `process.env` (undefined deletes) and returns the undo. */
function setEnv(values: Record<string, string | undefined>): () => void {
  const saved = Object.fromEntries(
    Object.keys(values).map((key) => [key, process.env[key]]),
  );
  const apply = (from: Record<string, string | undefined>) => {
    for (const [key, value] of Object.entries(from)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  apply(values);
  return () => apply(saved);
}

let dir: string;
let restoreEnv: (() => void) | undefined;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "git-env-"));
});

afterEach(async () => {
  restoreEnv?.();
  restoreEnv = undefined;
  await rm(dir, { recursive: true, force: true });
});

/*
 * `isGuardedGitEnv` is argv-parser's `isGuardedEnvKey`, imported by
 * `@discontent/cms` directly. It is only simple-git's own guard while both
 * resolve the same argv-parser: a simple-git bump that moves its exact pin
 * fails here until packages/cms/package.json follows.
 */
describe("the guard is simple-git's own", () => {
  /** The package directory `specifier` resolves to from `from`. */
  async function packageDir(from: string, specifier: string) {
    let path = createRequire(from).resolve(specifier);
    while (!path.endsWith(join("node_modules", specifier))) {
      if (dirname(path) === path)
        throw new Error(`no ${specifier} above ${from}`);
      path = dirname(path);
    }
    return realpath(path);
  }

  it("resolves the argv-parser simple-git itself uses", async () => {
    const cms = resolve(__dirname, "../packages/cms/package.json");
    const simpleGitDir = await packageDir(cms, "simple-git");
    expect(await packageDir(cms, "@simple-git/argv-parser")).toBe(
      await packageDir(
        join(simpleGitDir, "package.json"),
        "@simple-git/argv-parser",
      ),
    );
  });

  it("guards the names git reads and passes the rest", () => {
    const guarded = [
      "EDITOR",
      "VISUAL",
      "PAGER",
      "PREFIX",
      "SSH_ASKPASS",
      "GIT_X",
    ];
    const passed = ["HOME", "PATH", "SSH_AUTH_SOCK"];
    expect(guarded.filter((name) => !isGuardedGitEnv(name))).toEqual([]);
    expect(passed.filter((name) => isGuardedGitEnv(name))).toEqual([]);
  });
});

describe("gitWithEnv", () => {
  let inherited: NodeJS.ProcessEnv;

  beforeEach(async () => {
    const globalConfig = join(dir, "global.gitconfig");
    await writeFile(globalConfig, "[user]\n\tname = From The Global File\n");
    inherited = {
      PATH: process.env.PATH,
      HOME: dir,
      EDITOR: "an-editor-from-the-shell",
      GIT_EDITOR: "another-one",
      PAGER: "a-pager",
      GIT_CONFIG_GLOBAL: globalConfig,
      GIT_CONFIG_NOSYSTEM: "1",
    };
  });

  it("runs with the shell's EDITOR and PAGER set, and leaves them out", async () => {
    /*
     * With no editor variable and no TERM, git refuses its default `vi` and
     * `git var GIT_EDITOR` answers "" — so "" means neither variable reached
     * git. The control shows the same call naming an editor it was given.
     */
    const git = gitWithEnv({ baseDir: dir }, {}, inherited);
    expect(String(await git.raw(["var", "GIT_EDITOR"])).trim()).toBe("");
    const named = gitWithEnv(
      { baseDir: dir },
      { EDITOR: "a-named-editor" },
      inherited,
    );
    expect(String(await named.raw(["var", "GIT_EDITOR"])).trim()).toBe(
      "a-named-editor",
    );
  });

  it("keeps an inherited GIT_CONFIG_GLOBAL, and what it adds", async () => {
    const git = gitWithEnv(
      { baseDir: dir },
      { GIT_AUTHOR_NAME: "Added", GIT_AUTHOR_EMAIL: "added@test.local" },
      inherited,
    );
    expect(
      String(
        await git.raw(["config", "--global", "--get", "user.name"]),
      ).trim(),
    ).toBe("From The Global File");
    expect(String(await git.raw(["var", "GIT_AUTHOR_IDENT"]))).toMatch(
      /^Added </,
    );
  });

  it("drops an inherited GIT_DIR (a hook's) rather than refusing or following it", async () => {
    await simpleGit({ baseDir: dir }).init();
    const git = gitWithEnv(
      { baseDir: dir },
      {},
      { ...inherited, GIT_DIR: join(dir, "not-a-repository") },
    );
    expect(
      String(await git.raw(["rev-parse", "--absolute-git-dir"])).trim(),
    ).toBe(join(dir, ".git"));
  });
});

/*
 * The Pi's container sets `GIT_SSH_COMMAND` (deploy/pi/run.sh). A fake ssh
 * stands in for it: it refuses OpenSSH's `-G` probe (so git calls it the
 * "simple" variant, host then command), records each call, and runs the
 * command — `git-upload-pack '<path>'` or `git-receive-pack '<path>'` —
 * locally. `fakehost:<path>` makes git reach the bare repository through it.
 */
describe("GIT_SSH_COMMAND from the process environment", () => {
  let log: string;
  let remote: string;
  let local: string;

  async function sshCalls(): Promise<string[]> {
    const text = await readFile(log, "utf8").catch(() => "");
    return text.split("\n").filter(Boolean);
  }

  beforeEach(async () => {
    log = join(dir, "ssh.log");
    const fakeSsh = join(dir, "fake-ssh.sh");
    await writeFile(
      fakeSsh,
      [
        "#!/bin/sh",
        'if [ "$1" = "-G" ]; then exit 1; fi',
        `printf '%s\\n' "$*" >> '${log}'`,
        'exec sh -c "$2"',
        "",
      ].join("\n"),
    );
    await chmod(fakeSsh, 0o755);

    remote = join(dir, "remote.git");
    await mkdir(remote);
    await simpleGit({ baseDir: remote }).init(true);
    const seed = join(dir, "seed");
    await mkdir(seed);
    const seedGit = simpleGit({ baseDir: seed });
    await seedGit.init();
    await seedGit.addConfig("user.name", "Seed");
    await seedGit.addConfig("user.email", "seed@test.local");
    await seedGit.addConfig("commit.gpgsign", "false");
    await writeFile(join(seed, "a.txt"), "a\n");
    await seedGit.add(".");
    await seedGit.commit("Seed");
    await seedGit.push(remote, "HEAD:refs/heads/main");

    local = join(dir, "local");
    await mkdir(local);
    const localGit = simpleGit({ baseDir: local });
    await localGit.init();
    await localGit.addConfig("user.name", "Local");
    await localGit.addConfig("user.email", "local@test.local");
    await localGit.addConfig("commit.gpgsign", "false");
    await localGit.addRemote("pi", `fakehost:${remote}`);

    restoreEnv = setEnv({ GIT_SSH_COMMAND: fakeSsh });
  });

  it("is on the inherited list", () => {
    expect(INHERITED_GIT_ENV).toContain("GIT_SSH_COMMAND");
  });

  it("reaches git through a plain contentGit (the sync when it is set)", async () => {
    await contentGit({ baseDir: local }).fetch("pi", "main");
    expect(await sshCalls()).toEqual([`fakehost git-upload-pack '${remote}'`]);
  });

  it("reaches git through gitWithEnv, beside what the call adds", async () => {
    const git = gitWithEnv(
      { baseDir: local },
      { GIT_AUTHOR_NAME: "Added", GIT_AUTHOR_EMAIL: "added@test.local" },
    );
    await git.fetch("pi", "main");
    await git.raw(["checkout", "-q", "-b", "main", "FETCH_HEAD"]);
    await writeFile(join(local, "b.txt"), "b\n");
    await git.add(".");
    await git.commit("Local");
    await git.push("pi", "main");
    expect(await sshCalls()).toEqual([
      `fakehost git-upload-pack '${remote}'`,
      `fakehost git-receive-pack '${remote}'`,
    ]);
    const pushed = await simpleGit({ baseDir: remote }).raw([
      "log",
      "-1",
      "--format=%an",
      "main",
    ]);
    expect(pushed.trim()).toBe("Added");
  });

  it("is stripped by a bare simple-git 4 (the control)", async () => {
    /*
     * Without the allowlist git falls back to the real ssh, which cannot
     * resolve `fakehost.invalid` (RFC 6761), and the fake is never called.
     */
    const git = simpleGit({ baseDir: local, timeout: { block: 20_000 } });
    await git.addRemote("nowhere", `fakehost.invalid:${remote}`);
    await expect(git.fetch("nowhere", "main")).rejects.toThrow();
    expect(await sshCalls()).toEqual([]);
  });
});

describe("commit identity from the environment", () => {
  const IDENTITY = {
    GIT_AUTHOR_NAME: "Env Author",
    GIT_AUTHOR_EMAIL: "author@env.test",
    GIT_COMMITTER_NAME: "Env Committer",
    GIT_COMMITTER_EMAIL: "committer@env.test",
  };

  async function repo(name: string): Promise<string> {
    const path = join(dir, name);
    await mkdir(path);
    await simpleGit({ baseDir: path }).init();
    await writeFile(join(path, "a.txt"), "a\n");
    return path;
  }

  const identityOf = (path: string) =>
    simpleGit({ baseDir: path })
      .raw(["log", "-1", "--format=%an <%ae>|%cn <%ce>"])
      .then((out) => out.trim());

  beforeEach(() => {
    /* No config file supplies an identity: only the environment can. */
    restoreEnv = setEnv({
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      ...IDENTITY,
    });
  });

  it("comes through contentGit", async () => {
    const path = await repo("plain");
    const git = contentGit({ baseDir: path });
    await git.add(".");
    await git.raw(["-c", "commit.gpgsign=false", "commit", "-q", "-m", "One"]);
    expect(await identityOf(path)).toBe(
      "Env Author <author@env.test>|Env Committer <committer@env.test>",
    );
  });

  it("comes through gitWithEnv, with an added author winning (revert, merge)", async () => {
    const path = await repo("added");
    const git = gitWithEnv(
      { baseDir: path },
      { GIT_AUTHOR_NAME: "Curator", GIT_AUTHOR_EMAIL: "curator@test.local" },
    );
    await git.add(".");
    await git.raw(["-c", "commit.gpgsign=false", "commit", "-q", "-m", "One"]);
    expect(await identityOf(path)).toBe(
      "Curator <curator@test.local>|Env Committer <committer@env.test>",
    );
  });

  it("does not come through a bare simple-git 4 (the control)", async () => {
    /*
     * Stripped, the identity and `GIT_CONFIG_GLOBAL=/dev/null` are both gone:
     * git either finds none or reads the machine's own ~/.gitconfig.
     */
    const path = await repo("bare");
    const git = simpleGit({ baseDir: path });
    await git.add(".");
    const outcome = await git
      .raw(["-c", "commit.gpgsign=false", "commit", "-q", "-m", "One"])
      .then(
        () => identityOf(path),
        () => "refused",
      );
    expect(outcome).not.toBe(
      "Env Author <author@env.test>|Env Committer <committer@env.test>",
    );
  });

  it("is the config files the identity preflight reads", async () => {
    const path = await repo("preflight");
    const restoreCommitter = setEnv({ GIT_COMMITTER_EMAIL: undefined });
    try {
      /* GIT_CONFIG_GLOBAL=/dev/null and no repo config: no identity. */
      await expect(assertCommitIdentity(path)).rejects.toMatchObject({
        code: "no_git_identity",
      });
      const globalConfig = join(dir, "global.gitconfig");
      await writeFile(globalConfig, "[user]\n\temail = global@test.local\n");
      const restoreGlobal = setEnv({ GIT_CONFIG_GLOBAL: globalConfig });
      try {
        await expect(assertCommitIdentity(path)).resolves.toBeUndefined();
      } finally {
        restoreGlobal();
      }
    } finally {
      restoreCommitter();
    }
  });
});
