// @vitest-environment node
//
// `scripts/workstation-editor.sh update` builds beside the `.next` the running
// editor reads and swaps the two when the build is whole: the editor is up all
// through the build, a failed build never touches it, and one that doesn't
// answer is swapped back. The real script in a scratch checkout, with the
// commands it runs replaced by stubs that log their calls.

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = resolve(__dirname, "../scripts/workstation-editor.sh");
const OLD = "1111111122222222";
const NEW = "3333333344444444";

let root: string;
const editor = () => join(root, "repo/websites/recipe-website/editor");
const next = (path: string) => join(editor(), ".next", path);

function put(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function stub(name: string, body: string) {
  const path = join(root, "bin", name);
  put(path, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path, 0o755);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "workstation-editor-"));
  const script = join(root, "repo/scripts/workstation-editor.sh");
  mkdirSync(dirname(script), { recursive: true });
  mkdirSync(editor(), { recursive: true });
  copyFileSync(SCRIPT, script);

  stub("git", `case "$*" in *rev-parse*) echo ${NEW} ;; esac`);
  // `code`: what `/api/health` and a stylesheet answer from the build there.
  stub(
    "curl",
    `next="$EDITOR_DIR/.next"
case "$*" in
  *.css*) cat "$next/css-code" 2>/dev/null || printf 200 ;;
  */login*) echo '<link rel="stylesheet" href="/_next/static/chunks/a.css"/>' ;;
  *) cat "$next/code" 2>/dev/null || printf 200 ;;
esac`,
  );
  stub("sleep", ":");
  stub("journalctl", ":");
  // Which build is there when the editor is started or stopped.
  stub(
    "systemctl",
    `built=$(cat "$EDITOR_DIR/.next/server/page.js" 2>/dev/null || echo none)
case "$*" in
  *is-active*) echo "$SERVICE"; [ "$SERVICE" = active ] ;;
  *) echo "$2 $built" >> "$CALLS" ;;
esac`,
  );
  // As `next build`: everything but the cache goes first.
  stub(
    "pnpm",
    `if [ "$1" = install ]; then
  echo "install $*" >> "$INSTALLS"
  exit "\${INSTALL_EXIT:-0}"
fi
echo build >> "$CALLS"
out=$EDITOR_DIR/.next
[ -z "\${RECIPE_EDITOR_UPDATE_BUILD:-}" ] || out=$EDITOR_DIR/.next-update
mkdir -p "$out/cache/fetch-cache"
ls "$out/cache" > "$CACHE_SEEN"
echo stale > "$out/cache/fetch-cache/from-build"
find "$out" -mindepth 1 -maxdepth 1 ! -name cache -exec rm -rf {} +
mkdir "$out/server"
echo new > "$out/server/page.js"
echo 'import "./.next-update/types/routes.d.ts";' > "$EDITOR_DIR/next-env.d.ts"
[ -z "\${HEALTH_CODE:-}" ] || printf "$HEALTH_CODE" > "$out/code"
[ -z "\${CSS_CODE:-}" ] || printf "$CSS_CODE" > "$out/css-code"
if [ -n "\${STOP_SCRIPT:-}" ]; then
  pid=$PPID
  while ps -o args= -p "$pid" | grep -q workstation-editor; do
    script=$pid
    pid=$(ps -o ppid= -p "$pid" | tr -d ' ')
  done
  kill -TERM "$script"
fi
exit "\${BUILD_EXIT:-0}"`,
  );
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A build that finished: its files, the caches in it, and the stamp. */
function finishedBuild() {
  put(next("server/page.js"), "old\n");
  put(next("BUILD_ID"), "old-id");
  put(next("cache/turbopack/a"), "build cache");
  put(next("cache/fetch-cache/a"), "the running editor's");
  put(next("BUILT_FROM"), `${OLD}\n`);
}

function run(command: string, env: Record<string, string> = {}) {
  const result = spawnSync(
    "bash",
    [join(root, "repo/scripts/workstation-editor.sh"), command],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: root,
        PATH: `${join(root, "bin")}:${process.env.PATH}`,
        CALLS: join(root, "calls"),
        INSTALLS: join(root, "installs"),
        CACHE_SEEN: join(root, "cache-seen"),
        EDITOR_DIR: editor(),
        SERVICE: "active",
        ...env,
      },
    },
  );
  const lines = (name: string) =>
    existsSync(join(root, name))
      ? readFileSync(join(root, name), "utf8").trim().split("\n")
      : [];
  return {
    code: result.status,
    output: result.stdout + result.stderr,
    calls: lines("calls"),
    installs: lines("installs"),
    cacheSeen: lines("cache-seen"),
  };
}
const update = (env?: Record<string, string>) => run("update", env);

const page = () => readFileSync(next("server/page.js"), "utf8").trim();
const stamp = () => readFileSync(next("BUILT_FROM"), "utf8").trim();
const beside = () =>
  readdirSync(editor()).filter((name) => name.startsWith(".next-"));

describe("workstation-editor.sh update", () => {
  it("builds beside the running build, then swaps", () => {
    finishedBuild();
    const result = update();
    expect(result.output).toContain("running the build from 33333333");
    /* Not stopped, and `old` still in place, until the build is done. */
    expect(result.calls).toEqual(["build", "stop old", "start new"]);
    expect(result.code).toBe(0);
    expect(page()).toBe("new");
    expect(stamp()).toBe(NEW);
    expect(beside()).toEqual([]);
    expect(readFileSync(join(editor(), "next-env.d.ts"), "utf8")).toBe(
      'import "./.next/types/routes.d.ts";\n',
    );
  });

  it("hands on the build's cache, and nothing cached of the content", () => {
    finishedBuild();
    const result = update();
    expect(result.cacheSeen).toEqual(["fetch-cache", "turbopack"]);
    expect(readdirSync(next("cache"))).toEqual(["turbopack"]);
  });

  it("deletes old packages only once the new build answers", () => {
    finishedBuild();
    const { installs } = update();
    expect(installs).toHaveLength(2);
    expect(installs[0]).toContain("--config.modules-cache-max-age=");
    expect(installs[1]).not.toContain("modules-cache-max-age");
    rmSync(join(root, "installs"));
    expect(update({ HEALTH_CODE: "500" }).installs).toHaveLength(1);
  });

  it("keeps what `next dev` has in .next", () => {
    finishedBuild();
    put(next("dev/a"), "dev's");
    expect(update().code).toBe(0);
    expect(readFileSync(next("dev/a"), "utf8")).toBe("dev's");
  });

  it("leaves the editor alone when the build fails", () => {
    finishedBuild();
    const result = update({ BUILD_EXIT: "7" });
    expect(result.output).toContain("stays on the one from 11111111");
    expect(result).toMatchObject({ code: 7, calls: ["build"] });
    expect(page()).toBe("old");
    expect(readFileSync(next("BUILD_ID"), "utf8")).toBe("old-id");
    expect(stamp()).toBe(OLD);
    expect(existsSync(next("cache/fetch-cache/a"))).toBe(true);
    expect(readFileSync(join(editor(), "next-env.d.ts"), "utf8")).toContain(
      '"./.next/types/',
    );
    /* The next update takes the failed one's cache, and works. */
    const again = update();
    expect(again.code).toBe(0);
    expect(again.cacheSeen).toContain("turbopack");
    expect(stamp()).toBe(NEW);
  });

  it("leaves the editor alone when it is told to stop mid-build", () => {
    finishedBuild();
    const result = update({ STOP_SCRIPT: "1" });
    expect(result).toMatchObject({ code: 143, calls: ["build"] });
    expect(page()).toBe("old");
    expect(stamp()).toBe(OLD);
  });

  it("leaves the editor alone when the install fails", () => {
    finishedBuild();
    const result = update({ INSTALL_EXIT: "1" });
    expect(result).toMatchObject({ code: 1, calls: [] });
    expect(page()).toBe("old");
    expect(stamp()).toBe(OLD);
  });

  it.each([
    ["the new build does not answer", { HEALTH_CODE: "500" }],
    ["its pages have no styles", { CSS_CODE: "404" }],
  ])("goes back when %s", (_what, env) => {
    finishedBuild();
    const result = update(env);
    expect(result.output).toContain("back on the build from 11111111");
    expect(result.code).toBe(1);
    expect(result.calls).toEqual([
      "build",
      "stop old",
      "start new",
      "stop new",
      "start old",
    ]);
    expect(page()).toBe("old");
    expect(stamp()).toBe(OLD);
    expect(existsSync(next("cache/fetch-cache/a"))).toBe(true);
    expect(existsSync(join(editor(), ".next-previous"))).toBe(false);
  });

  it("first puts back the build an update killed mid-swap set aside", () => {
    finishedBuild();
    renameSync(join(editor(), ".next"), join(editor(), ".next-previous"));
    const result = update({ BUILD_EXIT: "1", SERVICE: "failed" });
    expect(result).toMatchObject({ code: 1, calls: ["restart old", "build"] });
    expect(stamp()).toBe(OLD);
  });

  it("does the same with half a build left in its place", () => {
    finishedBuild();
    renameSync(join(editor(), ".next"), join(editor(), ".next-previous"));
    put(next("server/page.js"), "half\n");
    put(next("dev/a"), "dev's");
    const result = run("restart", { SERVICE: "inactive" });
    expect(result).toMatchObject({ code: 0, calls: ["restart old"] });
    expect(readFileSync(next("dev/a"), "utf8")).toBe("dev's");
    expect(beside()).toEqual([]);
  });

  it("swaps on `install` too, over an editor that is running", () => {
    finishedBuild();
    const result = run("install");
    expect(result.code).toBe(0);
    expect(result.calls).toEqual([
      "daemon-reload old",
      "build",
      "enable old",
      "stop old",
      "start new",
    ]);
  });

  it("installs where there is no earlier build", () => {
    expect(update()).toMatchObject({
      code: 0,
      calls: ["build", "stop none", "start new"],
    });
    expect(stamp()).toBe(NEW);
  });

  it("says so when there is no earlier build to stay on", () => {
    const result = update({ BUILD_EXIT: "1" });
    expect(result.output).toContain("there is no earlier one");
    expect(result).toMatchObject({ code: 1, calls: ["build"] });
  });
});

describe("the editor's update build", () => {
  it("has a directory and type settings of its own", async () => {
    const dir = resolve(__dirname, "../websites/recipe-website/editor");
    const config = async (flag: string) => {
      const result = spawnSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `const { default: c } = await import(${JSON.stringify(join(dir, "next.config.mjs"))});
           console.log(JSON.stringify([c.distDir, c.typescript?.tsconfigPath]))`,
        ],
        {
          encoding: "utf8",
          env: { ...process.env, RECIPE_EDITOR_UPDATE_BUILD: flag },
        },
      );
      return JSON.parse(result.stdout);
    };
    expect(await config("")).toEqual([null, null]);
    expect(await config("1")).toEqual([".next-update", "tsconfig.update.json"]);
    /* The running build's route types would fail a build that dropped one. */
    const { include } = JSON.parse(
      readFileSync(join(dir, "tsconfig.update.json"), "utf8"),
    );
    expect(include.join()).not.toContain(".next/");
  });
});
