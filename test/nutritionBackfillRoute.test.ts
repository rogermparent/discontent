// @vitest-environment node
//
// 59b review: `POST /api/nutrition-backfill` through the route itself, auth
// for real (tokens minted per test). The job is a stand-in (`startSpec`
// mocked): nothing is fetched or written. Pinned: a read token's dry run
// reads at most 200 pages; an apply needs a write token; a write token's
// dry run may ask for more.

import { mkdtemp, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { startSpec } = vi.hoisted(() => ({ startSpec: vi.fn() }));
vi.mock(
  "../websites/recipe-website/editor/controller/jobs/kinds",
  async (original) => ({
    ...(await original<object>()),
    startSpec,
  }),
);

import { auth } from "./stub_auth.js";
import {
  addTokenToUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";

const { POST: backfillRoute } =
  await import("../websites/recipe-website/editor/src/app/api/nutrition-backfill/route");

const EDITOR = "admin@nextmail.com";

let contentDirectory: string;

async function mint(scope: "read" | "write"): Promise<string> {
  await writeUser(contentDirectory, { email: EDITOR, password: "hashed" });
  return addTokenToUser(contentDirectory, EDITOR, `backfill-${scope}`, {
    scope,
  });
}

function post(body: unknown, token: string) {
  return backfillRoute(
    new Request("http://editor/api/nutrition-backfill", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "backfill-route-"));
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  auth.mockReset();
  auth.mockResolvedValue(null);
  startSpec.mockReset();
  startSpec.mockResolvedValue({
    job: "job-1",
    stored: true,
    done: Promise.resolve({ job: "job-1" }),
  });
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("POST /api/nutrition-backfill", () => {
  it("caps a read token's dry run at 200 pages, and refuses it an apply", async () => {
    const read = await mint("read");
    const capped = await post({ limit: 201 }, read);
    expect(capped.status).toBe(403);
    expect((await capped.json()).error).toMatchObject({
      code: "forbidden",
      message: expect.stringMatching(/at most 200 pages/),
    });
    const applied = await post({ apply: true }, read);
    expect(applied.status).toBe(403);
    expect(startSpec).not.toHaveBeenCalled();

    const started = await post({ limit: 200 }, read);
    expect(started.status).toBe(202);
    expect(await started.json()).toEqual({ job: "job-1", stored: true });
    expect(startSpec.mock.calls[0][0]).toMatchObject({
      kind: "nutrition-backfill",
      limit: 200,
    });
    expect(startSpec.mock.calls[0][0]).not.toHaveProperty("apply");
  });

  it("lets a write token's dry run ask for more", async () => {
    const write = await mint("write");
    const started = await post({ limit: 500 }, write);
    expect(started.status).toBe(202);
    expect(startSpec.mock.calls[0][0]).toMatchObject({ limit: 500 });
  });
});
