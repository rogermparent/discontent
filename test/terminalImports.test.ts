// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importsAlert } from "../websites/recipe-website/editor/controller/push/alerts";
import {
  watchTerminalImports,
  type TerminalImports,
} from "../websites/recipe-website/editor/controller/push/terminalImports";
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import {
  newJobMeta,
  updateJobMeta,
  writeJobMeta,
  type JobMeta,
} from "../websites/recipe-website/editor/controller/jobs/store";
import { ulid } from "@discontent/cms/util/ulid";

/*
 * The editor's alert for an import another process ran: found in the jobs
 * directory they share, once, and one for several that end together.
 */

let dir: string;
let watching: TerminalImports;
const alert = vi.fn(async (_dir: string, _metas: readonly JobMeta[]) => {});
const told = () =>
  alert.mock.calls.map(([, metas]) => metas.map(({ label }) => label));
const settle = () => new Promise((done) => setTimeout(done, 250));

/** A job of another process, started. */
async function start(label: string, over: Partial<JobMeta> = {}) {
  const meta: JobMeta = {
    ...newJobMeta(ulid(), {
      kind: "import-url",
      label,
      spec: {},
      status: "running",
    }),
    pid: process.pid + 1,
    ...over,
  };
  await writeJobMeta(dir, meta);
  return meta.id;
}
const end = (id: string, over: Partial<JobMeta> = {}) =>
  updateJobMeta(dir, id, {
    status: "done",
    endedAt: Date.now(),
    result: { slug: "onion-soup", name: "Onion Soup" },
    ...over,
  });

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "terminal-imports-"));
  alert.mockClear();
  watching = await watchTerminalImports({ dir, gatherMs: 60, alert });
});
afterEach(() => {
  watching.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("an import run in a terminal", () => {
  it("is told once, when it ends", async () => {
    const id = await start("soup");
    await settle();
    expect(told()).toEqual([]);
    await end(id);
    await vi.waitFor(() => expect(told()).toEqual([["soup"]]));
    /* Its record written again says nothing new. */
    await updateJobMeta(dir, id, { updatedAt: Date.now() });
    await settle();
    expect(told()).toHaveLength(1);
  });

  it("is one alert for those that end together", async () => {
    const [a, b] = [await start("a"), await start("b")];
    await end(a);
    await end(b, { status: "failed", result: undefined });
    await vi.waitFor(() => expect(told()).toEqual([["a", "b"]]));
  });

  it("isn't told twice when the editor ran it itself", async () => {
    await runJob(
      { kind: "import-url", label: "mine", spec: {} },
      async () => ({ slug: "x", name: "X" }),
      { dir, mirror: null },
    );
    await settle();
    expect(told()).toEqual([]);
  });

  it("says nothing of a dry run, a cancel, another job, or one long over", async () => {
    await end(await start("dry"), { result: { dryRun: true, slug: "x" } });
    await end(await start("stopped"), { status: "cancelled" });
    await end(await start("curator", { kind: "agent" }));
    await end(await start("old"), { endedAt: Date.now() - 60_000 });
    await settle();
    expect(told()).toEqual([]);
  });
});

describe("importsAlert", () => {
  const job = (id: string, over: Partial<JobMeta> = {}): JobMeta => ({
    ...newJobMeta(id, { kind: "import-url", label: id, spec: {} }),
    status: "done",
    result: { slug: id.toLowerCase(), name: id },
    ...over,
  });

  it("counts what came in and what failed, and opens the jobs", () => {
    expect(
      importsAlert([
        job("Soup"),
        job("Lists", {
          kind: "import-list",
          result: {
            results: [
              { status: "imported", slug: "a", name: "Pie" },
              { status: "failed" },
            ],
          },
        }),
        job("Bad", { status: "failed", result: undefined }),
      ]),
    ).toEqual({
      kind: "imports",
      title: "Imported 2 recipes, 2 failed",
      body: "Soup, Pie",
      url: "/jobs",
      tag: "import:Bad",
    });
  });

  it("is a single import's own alert, and none for none", () => {
    expect(importsAlert([job("Soup")])).toMatchObject({
      title: "Imported Soup",
      url: "/recipe/soup",
    });
    expect(importsAlert([])).toBeUndefined();
  });
});
