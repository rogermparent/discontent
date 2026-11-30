// @vitest-environment node
//
// 54a: `/api/settings/curator` — Settings › Tools › Advanced's "Rename taken
// slugs automatically" — with the route's own auth for real (the `@/auth`
// stub, tokens minted per test), and the switch read strictly: only an
// explicit `true` is on.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import {
  addTokenToUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";
import { auth } from "./stub_auth.js";

const { GET, PUT } =
  await import("../websites/recipe-website/editor/src/app/api/settings/curator/route");
const { readRenameTakenSlugs } =
  await import("../websites/recipe-website/editor/controller/agent/takenSlugs");
const { readSettings } =
  await import("../websites/recipe-website/editor/src/settings");

const EDITOR = "admin@nextmail.com";

let settingsDir: string;
let contentDirectory: string;

async function mint(scope: "read" | "write"): Promise<string> {
  await writeUser(contentDirectory, { email: EDITOR, password: "hashed" });
  return addTokenToUser(contentDirectory, EDITOR, `curator-${scope}`, {
    scope,
  });
}

const put = (body: unknown, token?: string) =>
  PUT(
    new Request("http://editor/api/settings/curator", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    }),
  );

const get = (token?: string) =>
  GET(
    new Request("http://editor/api/settings/curator", {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    }),
  );

beforeEach(async () => {
  settingsDir = await mkdtemp(join(tmpdir(), "curator-settings-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "curator-content-"));
  vi.stubEnv("SETTINGS_DIRECTORY", settingsDir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  auth.mockReset();
  auth.mockResolvedValue(null);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await closeCachedEnvironments();
  await rm(settingsDir, { recursive: true, force: true });
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("/api/settings/curator (54a)", () => {
  it("is off by default; a guest is 401 and a read token 403 on a PUT; a write token sets it", async () => {
    expect((await get()).status).toBe(401);
    expect((await put({ renameTakenSlugs: true })).status).toBe(401);

    const read = await mint("read");
    const seen = await get(read);
    expect(seen.status).toBe(200);
    expect(await seen.json()).toEqual({ renameTakenSlugs: false });
    expect((await put({ renameTakenSlugs: true }, read)).status).toBe(403);
    expect(await readRenameTakenSlugs()).toBe(false);

    const write = await mint("write");
    const on = await put({ renameTakenSlugs: true }, write);
    expect(on.status).toBe(200);
    expect(await on.json()).toEqual({ renameTakenSlugs: true });
    expect(await readRenameTakenSlugs()).toBe(true);
    expect((await readSettings()).curatorRenameTakenSlugs).toBe(true);

    /* A bad value writes nothing. */
    expect((await put({ renameTakenSlugs: "yes" }, write)).status).toBe(400);
    expect((await put({}, write)).status).toBe(400);
    expect(await readRenameTakenSlugs()).toBe(true);

    const off = await put({ renameTakenSlugs: false }, write);
    expect(await off.json()).toEqual({ renameTakenSlugs: false });
    expect(await readRenameTakenSlugs()).toBe(false);
  });

  it("reads on only for an explicit true (fails closed)", async () => {
    const file = join(settingsDir, "settings.json");
    expect(await readRenameTakenSlugs()).toBe(false);
    for (const value of ["true", 1, null, {}]) {
      await writeFile(file, JSON.stringify({ curatorRenameTakenSlugs: value }));
      expect(await readRenameTakenSlugs()).toBe(false);
    }
    await writeFile(file, "{ not json");
    expect(await readRenameTakenSlugs()).toBe(false);
    await writeFile(file, JSON.stringify({ curatorRenameTakenSlugs: true }));
    expect(await readRenameTakenSlugs()).toBe(true);
  });
});
