// @vitest-environment node
//
// 50 confirm (b06): `POST /api/shopping/merges/ask` takes `task: "revise"`
// only. 49b's `task: "find"` ("Look for more", replaced by 50b's tidy) is
// gone: such a body gets the route's ordinary 400 validation answer, and no
// job starts. Through the route itself, auth for real (a token minted per
// test); `runSpec` and `startSpec` are spies — never a real model.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { simpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

const { runSpec, startSpec } = vi.hoisted(() => ({
  runSpec: vi.fn(),
  startSpec: vi.fn(),
}));
vi.mock(
  "../websites/recipe-website/editor/controller/jobs/kinds",
  async (original) => ({
    ...(await original<object>()),
    runSpec,
    startSpec,
  }),
);

import { auth } from "./stub_auth.js";
import {
  addTokenToUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";

const { POST: askRoute } =
  await import("../websites/recipe-website/editor/src/app/api/shopping/merges/ask/route");

const EDITOR = "admin@nextmail.com";

let contentDirectory: string;

async function mint(): Promise<string> {
  await writeUser(contentDirectory, { email: EDITOR, password: "hashed" });
  return addTokenToUser(contentDirectory, EDITOR, "ask-read", {
    scope: "read",
  });
}

function post(body: unknown, token: string) {
  return askRoute(
    new Request("http://editor/api/shopping/merges/ask", {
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
  contentDirectory = await mkdtemp(join(tmpdir(), "shopping-ask-route-"));
  const git = simpleGit({ baseDir: contentDirectory });
  await git.init();
  await git.addConfig("user.email", "curator@test.local");
  await git.addConfig("user.name", "Test Curator");
  await git.addConfig("commit.gpgsign", "false");
  await writeFile(
    join(contentDirectory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await git.add(".");
  await git.commit("Initial commit");
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  auth.mockReset();
  auth.mockResolvedValue(null);
  runSpec.mockReset();
  startSpec.mockReset();
});

afterEach(async () => {
  await closeCachedEnvironments();
  vi.unstubAllEnvs();
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("POST /api/shopping/merges/ask", () => {
  it('answers task "find" with the ordinary 400 validation error, and starts nothing', async () => {
    const token = await mint();
    for (const body of [
      { task: "find" },
      { task: "find", claude: true, wait: true },
    ]) {
      const response = await post(body, token);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect((await response.json()).error.code).toBe("validation");
    }
    expect(runSpec).not.toHaveBeenCalled();
    expect(startSpec).not.toHaveBeenCalled();
  });

  it("refuses a read token that names Claude, before anything is read (Db10)", async () => {
    const token = await mint();
    const ask = { task: "revise", id: "abc", note: "use grams" };
    for (const body of [
      { ...ask, claude: true },
      { ...ask, model: "claude" },
    ]) {
      const response = await post(body, token);
      expect(response.status, JSON.stringify(body)).toBe(403);
      expect((await response.json()).error.code).toBe("forbidden");
    }
    expect(runSpec).not.toHaveBeenCalled();
    expect(startSpec).not.toHaveBeenCalled();
  });

  it("still validates a revise the same way: no note, or neither an id nor keys", async () => {
    const token = await mint();
    const noNote = await post({ task: "revise", id: "abc" }, token);
    expect(noNote.status).toBe(400);
    expect((await noNote.json()).error.code).toBe("validation");
    const nothingNamed = await post(
      { task: "revise", note: "use grams" },
      token,
    );
    expect(nothingNamed.status).toBe(400);
    expect((await nothingNamed.json()).error.message).toContain(
      "Name exactly one of `id` or `keys`.",
    );
    expect(startSpec).not.toHaveBeenCalled();
  });
});
