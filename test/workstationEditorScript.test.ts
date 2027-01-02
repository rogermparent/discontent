// @vitest-environment node
//
// `scripts/workstation-editor.sh update` when the build fails: `next build`
// has emptied `.next` by then, so the script puts the last finished build
// back and starts the editor on it again, instead of leaving it with half a
// build no restart fixes. The real script in a scratch checkout, with the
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
  stub("curl", "printf 200");
  stub("sleep", ":");
  stub("journalctl", ":");
  stub(
    "systemctl",
    `echo "systemctl $*" >> "$CALLS"
case "$*" in *is-active*) echo "$SERVICE"; [ "$SERVICE" = active ] ;; esac`,
  );
  // The save check, on whichever build is there.
  stub(
    "node",
    `echo "check $(cat ${editor()}/.next/server/page.js)" >> "$CALLS"
exit "\${CHECK_EXIT:-0}"`,
  );
  // As `next build`: everything but the cache goes first.
  stub(
    "pnpm",
    `[ "$1" = install ] && exit "\${INSTALL_EXIT:-0}"
echo build >> "$CALLS"
out=websites/recipe-website/editor/.next
mkdir -p "$out"
find "$out" -mindepth 1 -maxdepth 1 ! -name cache -exec rm -rf {} +
mkdir "$out/server"
echo new > "$out/server/page.js"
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

/** A build that finished: its files, the cache Next keeps, and the stamp. */
function finishedBuild() {
  put(next("server/page.js"), "old\n");
  put(next("BUILD_ID"), "old-id");
  put(next("cache/fetch-cache/a"), "cached");
  put(next("BUILT_FROM"), `${OLD}\n`);
}

function update(env: Record<string, string> = {}) {
  const result = spawnSync(
    "bash",
    [join(root, "repo/scripts/workstation-editor.sh"), "update"],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        HOME: root,
        PATH: `${join(root, "bin")}:${process.env.PATH}`,
        CALLS: join(root, "calls"),
        SERVICE: "active",
        ...env,
      },
    },
  );
  const calls = existsSync(join(root, "calls"))
    ? readFileSync(join(root, "calls"), "utf8")
    : "";
  return {
    code: result.status,
    output: result.stdout + result.stderr,
    built: calls.includes("build\n"),
    checked: calls.match(/(?<=^check ).*$/gm) ?? [],
    restarts: (calls.match(/ restart /g) ?? []).length,
  };
}

const page = () => readFileSync(next("server/page.js"), "utf8").trim();
const stamp = () => readFileSync(next("BUILT_FROM"), "utf8").trim();
const leftovers = () =>
  readdirSync(editor()).filter((name) => name.startsWith(".next-previous"));

describe("workstation-editor.sh update", () => {
  it("runs the new build when it finishes, and keeps no copy", () => {
    finishedBuild();
    const result = update();
    expect(result.output).toContain("healthy");
    expect(result).toMatchObject({ code: 0, restarts: 1 });
    expect(page()).toBe("new");
    expect(stamp()).toBe(NEW);
    expect(existsSync(next("cache/fetch-cache/a"))).toBe(true);
    expect(leftovers()).toEqual([]);
  });

  it("goes back to the last build when the new one fails", () => {
    finishedBuild();
    const result = update({ BUILD_EXIT: "7" });
    expect(result.output).toContain("back on the one from 11111111");
    expect(result).toMatchObject({ code: 7, restarts: 1 });
    expect(page()).toBe("old");
    expect(readFileSync(next("BUILD_ID"), "utf8")).toBe("old-id");
    expect(stamp()).toBe(OLD);
    expect(existsSync(next("cache/fetch-cache/a"))).toBe(true);
    expect(leftovers()).toEqual([]);
  });

  it("tries a save with the new build before the editor runs it", () => {
    finishedBuild();
    expect(update().checked).toEqual(["new"]);
    expect(readFileSync(join(root, "calls"), "utf8")).toMatch(
      /build\ncheck new\n[^]*restart/,
    );
  });

  it.each([
    ["1", "does not work with this build"],
    ["2", "could not run (exit 2)"],
  ])("keeps the last build when the save check exits %s", (exit, said) => {
    finishedBuild();
    const result = update({ CHECK_EXIT: exit });
    expect(result.output).toContain(said);
    expect(result.output).toContain("back on the one from 11111111");
    expect(result).toMatchObject({ code: Number(exit), restarts: 1 });
    expect(page()).toBe("old");
    expect(stamp()).toBe(OLD);
  });

  it("updates without the check only when told to, and says so", () => {
    finishedBuild();
    const result = update({ SAVE_CHECK: "off" });
    expect(result.output).toContain("NOT RUN");
    expect(result).toMatchObject({ code: 0, checked: [] });
    expect(page()).toBe("new");
  });

  it("leaves an editor that was stopped on purpose stopped", () => {
    finishedBuild();
    const result = update({ BUILD_EXIT: "1", SERVICE: "inactive" });
    expect(result).toMatchObject({ code: 1, restarts: 0 });
    expect(page()).toBe("old");
  });

  it("goes back when it is told to stop mid-build", () => {
    finishedBuild();
    const result = update({ STOP_SCRIPT: "1" });
    expect(result.code).not.toBe(0);
    expect(page()).toBe("old");
    expect(stamp()).toBe(OLD);
  });

  it("goes back to the copy an update killed outright left behind", () => {
    finishedBuild();
    put(join(editor(), ".next-previous/server/page.js"), "older\n");
    put(join(editor(), ".next-previous/BUILT_FROM"), `${OLD}\n`);
    rmSync(next("BUILT_FROM"));
    put(next("server/page.js"), "half\n");
    expect(update({ BUILD_EXIT: "1" }).code).toBe(1);
    expect(page()).toBe("older");
  });

  it("does not touch the running build when the install fails", () => {
    finishedBuild();
    const result = update({ INSTALL_EXIT: "1" });
    expect(result).toMatchObject({ code: 1, built: false, restarts: 0 });
    expect(page()).toBe("old");
    expect(stamp()).toBe(OLD);
  });

  it("says so when there is no earlier build to go back to", () => {
    const result = update({ BUILD_EXIT: "1" });
    expect(result.output).toContain("no earlier one to go back to");
    expect(result).toMatchObject({ code: 1, restarts: 0 });
  });
});
