// @vitest-environment node
//
// Wave 2c: loading the guard leaves Node's own global dispatcher alone.
// undici 8's entry installs a wrapped undici 8 `Agent` as the global
// `fetch`'s default (`Symbol.for("undici.globalDispatcher.1")`); the guard
// imports `Agent` and `Dispatcher1Wrapper` by path so that never runs
// (`packages/url-guard/pinnedDispatcher.ts`). Checked in a child process,
// so no other test's undici (jsdom loads undici 8) has run there first.

import { execa } from "execa";
import { join } from "path";
import { describe, expect, it } from "vitest";

import { EDITOR_DIR, TIMEOUT } from "./cliProcess";

const SCRIPT = join(__dirname, "fixtures/urlGuard/globalDispatcher.ts");

describe("the guard and the global dispatcher (wave 2c)", () => {
  it(
    "leaves Node's own global dispatcher in place, and both fetches work",
    async () => {
      const { stdout } = await execa(
        join(EDITOR_DIR, "node_modules/.bin/tsx"),
        [SCRIPT],
        { timeout: TIMEOUT },
      );
      expect(JSON.parse(stdout.trim().split("\n").at(-1)!)).toEqual({
        hadNodeDispatcher: true,
        beforeName: "Agent",
        same: true,
        undici8Global: false,
        pinned: "ok",
        plain: "ok",
      });
    },
    TIMEOUT,
  );
});
