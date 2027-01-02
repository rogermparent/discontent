// @vitest-environment node
//
// A change that could not reach the other editor is asked about again until it
// does: the waits, a computer waking, what counts as news, and what a mirror
// knows its workstation holds. Two real editors with the link between them cut
// are `editor/playwright/tests/two-editors.spec.ts`.

import { execFileSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { simpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { gitWithEnv } from "@discontent/cms/git/client";
import {
  recordSyncAttempt,
  type MirrorSyncState,
} from "@discontent/cms/git/syncState";
import { gitSync } from "../websites/recipe-website/editor/controller/curation/sync";
import { attentionKey } from "../websites/recipe-website/editor/controller/instance/notify";
import { onlyAsksAgain } from "../websites/recipe-website/editor/controller/instance/runner";
import {
  createSyncRetry,
  syncRetryDelays,
  watchForWake,
  SYNC_RETRY_DELAYS_MS,
} from "../websites/recipe-website/editor/controller/instance/syncRetry";
import { syncWorthRecording } from "../websites/recipe-website/editor/controller/jobs/kinds";
import {
  lastReceived,
  noteWorkstationHolds,
  waitingFor,
} from "../websites/recipe-website/editor/controller/sync/waiting";

const MINUTE = 60_000;

describe("asking again", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("waits longer each time, then a quarter of an hour for as long as it takes", () => {
    let asked = 0;
    const retry = createSyncRetry(() => (asked += 1), SYNC_RETRY_DELAYS_MS);
    const waits = [...SYNC_RETRY_DELAYS_MS, 15 * MINUTE, 15 * MINUTE];
    waits.forEach((ms, index) => {
      retry.again();
      expect(retry.nextAt).toBe(Date.now() + ms);
      vi.advanceTimersByTime(ms - 1);
      expect(asked).toBe(index);
      vi.advanceTimersByTime(1);
      expect(asked).toBe(index + 1);
      expect(retry.nextAt).toBeUndefined();
    });
  });

  it("stops once it arrived, and starts from the shortest wait the next time", () => {
    let asked = 0;
    const retry = createSyncRetry(() => (asked += 1), [1_000, 9_000]);
    retry.again();
    retry.again();
    retry.arrived();
    vi.advanceTimersByTime(60 * MINUTE);
    expect(asked).toBe(0);
    retry.again();
    vi.advanceTimersByTime(1_000);
    expect(asked).toBe(1);
  });

  it("never asks by itself about a conflict, and seldom about what a person must do", () => {
    let asked = 0;
    const retry = createSyncRetry(() => (asked += 1), [1_000, 9_000]);
    retry.again();
    retry.never();
    vi.advanceTimersByTime(60 * MINUTE);
    expect(asked).toBe(0);
    retry.slowly();
    vi.advanceTimersByTime(8_999);
    expect(asked).toBe(0);
    vi.advanceTimersByTime(1);
    expect(asked).toBe(1);
    retry.again();
    retry.dispose();
    retry.again();
    vi.advanceTimersByTime(60 * MINUTE);
    expect(asked).toBe(1);
  });

  it("takes a test's own waits on a test server only", () => {
    const own = { RECIPE_TEST_SYNC_RETRY_MS: "5,10" } as never as object;
    const env = (more: object) => ({ ...own, ...more }) as NodeJS.ProcessEnv;
    expect(syncRetryDelays(env({}))).toBe(SYNC_RETRY_DELAYS_MS);
    expect(syncRetryDelays(env({ TEST_MODE: "true" }))).toEqual([5, 10]);
  });
});

describe("waking", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("is told by a gap in the clock, and not by a slow minute", () => {
    const woke: number[] = [];
    const stop = watchForWake((ms) => woke.push(ms), {
      checkMs: 1_000,
      gapMs: 10_000,
    });
    vi.advanceTimersByTime(30_000);
    /* A rebuild held the thread. */
    vi.setSystemTime(Date.now() + 8_000);
    vi.advanceTimersByTime(1_000);
    expect(woke).toEqual([]);
    /* A night: timers stand still, the clock does not. */
    vi.setSystemTime(Date.now() + 8 * 60 * MINUTE);
    vi.advanceTimersByTime(1_000);
    expect(woke).toEqual([8 * 60 * MINUTE]);
    vi.advanceTimersByTime(30_000);
    expect(woke).toHaveLength(1);
    stop();
  });
});

describe("what is news", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "sync-retry-"));
    await simpleGit(dir).init();
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("only a retry or a wake asks again; anything else is someone's ask", () => {
    expect(onlyAsksAgain(["retry"])).toBe(true);
    expect(onlyAsksAgain(["wake", "retry"])).toBe(true);
    expect(onlyAsksAgain(["retry", "change"])).toBe(false);
    expect(onlyAsksAgain([])).toBe(false);
  });

  it("a night of tries is one failure, and told once a change has waited a day", async () => {
    const at = (hours: number) => new Date(Date.UTC(2027, 0, 1, hours));
    const attempt = (hours: number, again: boolean) =>
      recordSyncAttempt(dir, {
        remote: "pi",
        outcome: "unreachable",
        waiting: { count: 2, since: at(0).toISOString() },
        again,
        at: at(hours),
      });
    let state: MirrorSyncState = await attempt(0, false);
    for (let hour = 1; hour < 24; hour++) state = await attempt(hour, true);
    expect(state.consecutiveFailures).toBe(1);
    expect(attentionKey(state, at(23))).toBeNull();
    expect(attentionKey(state, at(24))).toBe("pi:failing");

    /* A race in between sent nothing, so it forgets nothing. */
    state = await recordSyncAttempt(dir, { remote: "pi", outcome: "raced" });
    expect(state.waiting?.count).toBe(2);
    state = await recordSyncAttempt(dir, { remote: "pi", outcome: "synced" });
    expect(state.waiting).toBeUndefined();
    expect(attentionKey(state, at(72))).toBeNull();
  });

  it("a try that fails as the last one did leaves no row on the jobs page", () => {
    const result = {
      remote: "pi",
      branch: "main",
      outcome: "unreachable" as const,
      pulled: 0,
      pushed: 0,
      steps: [],
      head: "",
      state: { remote: "pi" } as MirrorSyncState,
    };
    expect(syncWorthRecording(result)).toBe(true);
    expect(syncWorthRecording({ ...result, repeated: true })).toBe(false);
  });
});

describe("between two repositories", () => {
  let root: string;
  const desk = () => simpleGit(join(root, "desk"));
  const pi = () => simpleGit(join(root, "pi"));
  const head = async (git = pi()) => (await git.revparse(["HEAD"])).trim();
  const commit = async (where: "desk" | "pi", name: string, date?: string) => {
    await writeFile(join(root, where, name), name);
    const baseDir = join(root, where);
    const git = date
      ? gitWithEnv({ baseDir }, { GIT_COMMITTER_DATE: date })
      : simpleGit(baseDir);
    await git.add(name);
    await git.commit(name);
  };

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "sync-retry-"));
    await mkdir(join(root, "desk"));
    await desk().init(["-b", "main"]);
    await simpleGit(root)
      .raw(["config", "--list"])
      .catch(() => "");
    for (const where of ["desk", "pi"] as const) {
      if (where === "pi") {
        await commit("desk", "first");
        await simpleGit(root).clone(join(root, "desk"), "pi");
        await pi().raw([
          "config",
          "receive.denyCurrentBranch",
          "updateInstead",
        ]);
      }
      const git = simpleGit(join(root, where));
      await git.raw(["config", "user.name", where]);
      await git.raw(["config", "user.email", `${where}@test.local`]);
      await git.raw(["config", "commit.gpgsign", "false"]);
    }
    await desk().addRemote("pi", join(root, "pi"));
    await desk().fetch("pi");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    return rm(root, { recursive: true, force: true });
  });

  it("a mirror counts what its workstation is not known to hold, from the oldest", async () => {
    expect(await waitingFor(pi(), "origin/main")).toBeUndefined();
    await commit("pi", "one", "2027-01-01T08:00:00Z");
    await commit("pi", "two", "2027-01-01T09:00:00Z");
    const two = await head();
    await commit("pi", "three", "2027-01-01T10:00:00Z");
    expect(await waitingFor(pi(), "origin/main")).toEqual({
      count: 3,
      since: "2027-01-01T08:00:00.000Z",
    });
    await noteWorkstationHolds(join(root, "pi"), two);
    expect(await waitingFor(pi(), "origin/main")).toEqual({
      count: 1,
      since: "2027-01-01T10:00:00.000Z",
    });
    /* An older answer that comes late takes nothing back. */
    await noteWorkstationHolds(
      join(root, "pi"),
      (await pi().revparse(["HEAD~3"])).trim(),
    );
    expect((await waitingFor(pi(), "origin/main"))?.count).toBe(1);
  });

  it("what the workstation pushed to a mirror waits for nothing", async () => {
    expect(await lastReceived(join(root, "pi"))).toBeUndefined();
    await commit("desk", "sent");
    await desk().push("pi", "main");
    const sent = await head(desk());
    expect(await head()).toBe(sent);
    await commit("pi", "own");
    expect(await lastReceived(join(root, "pi"))).toBe(sent);
  });

  /*
   * simple-git answers a git that fails without a word as if it had worked. A
   * broken link can end a push just so, and the sync said "synced".
   */
  it("a push that ends without a word is no success", async () => {
    await commit("desk", "unsent");
    const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    const shim = join(root, "bin/git");
    await mkdir(join(root, "bin"));
    await writeFile(
      shim,
      `#!/bin/sh\nfor word; do [ "$word" = push ] && exit 141; done\nexec ${real} "$@"\n`,
    );
    await chmod(shim, 0o755);
    vi.stubEnv("PATH", `${join(root, "bin")}:${process.env.PATH}`);
    const result = await gitSync(
      { contentDirectory: join(root, "desk") },
      { remote: "pi" },
    );
    expect(result.outcome).toBe("unreachable");
    expect(result.message).toContain("git ended early");
    expect(result.state.waiting?.count).toBe(1);
    const again = await gitSync(
      { contentDirectory: join(root, "desk") },
      { remote: "pi", again: true },
    );
    expect(again.repeated).toBe(true);
    expect(again.state.consecutiveFailures).toBe(1);
  });
});
