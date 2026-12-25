// @vitest-environment node
//
// 64d (D2, D3): a line a device added offline carries the id it minted, so
// a replayed add can't add it twice — and one removed since it first landed
// is not put back (removal wins). Through `/api/shopping` itself, auth for
// real (a token minted per test), on a real git repository, and the CLI's
// `--id`.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { simpleGit, type SimpleGit } from "simple-git";
import { ulid } from "@discontent/cms/util/ulid";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import { auth } from "./stub_auth.js";
import {
  addTokenToUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import { addToShopping } from "../websites/recipe-website/editor/controller/curation/shopping";
import { sessionKeyOf } from "../websites/recipe-website/editor/src/pwa/sessionKey";

const route =
  await import("../websites/recipe-website/editor/src/app/api/shopping/route");

const shelf =
  await import("../websites/recipe-website/editor/src/app/api/inventory/route");

vi.setConfig({ testTimeout: 30_000 });

const EDITOR = "admin@nextmail.com";

let contentDirectory: string;
let git: SimpleGit;

async function mint(): Promise<string> {
  await writeUser(contentDirectory, { email: EDITOR, password: "hashed" });
  return addTokenToUser(contentDirectory, EDITOR, "phone", { scope: "write" });
}

function call(
  method: "POST" | "PATCH",
  body: unknown,
  token?: string,
  owner?: string,
): Promise<Response> {
  const handler = method === "POST" ? route.POST : route.PATCH;
  return handler(
    new Request("http://editor/api/shopping", {
      method,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(owner ? { "x-shopping-owner": owner } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
}

const id = () => ulid().toLowerCase();

async function subjects(): Promise<string[]> {
  return (await git.log()).all.map((entry) => entry.message);
}

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "shopping-client-ids-"));
  git = simpleGit({ baseDir: contentDirectory });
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
});

afterEach(async () => {
  await closeCachedEnvironments();
  vi.unstubAllEnvs();
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("a device's outbox for another account (69d review)", () => {
  it("answers 409 owner and changes nothing; the same account's, or no header, goes", async () => {
    const token = await mint();
    auth.mockResolvedValue({ user: { id: "user-b", email: EDITOR } });
    const before = (await subjects()).length;
    for (const method of ["POST", "PATCH"] as const) {
      const refused = await call(
        method,
        method === "POST" ? { items: ["paper towels"] } : { check: ["x"] },
        token,
        sessionKeyOf("user-a"),
      );
      expect(refused.status).toBe(409);
      expect((await refused.json()).error.code).toBe("owner");
    }
    expect((await subjects()).length).toBe(before);

    const mine = await call(
      "POST",
      { items: ["paper towels"] },
      token,
      sessionKeyOf("user-b"),
    );
    expect(mine.status).toBe(200);
    /* The CLI, MCP and the API send no header: nothing is checked. */
    const plain = await call("POST", { items: ["2 lemons"] }, token);
    expect(plain.status).toBe(200);
  });

  it("nor puts what another account bought on the shelf", async () => {
    const token = await mint();
    auth.mockResolvedValue({ user: { id: "user-b", email: EDITOR } });
    const put = (owner: string) =>
      shelf.PATCH(
        new Request("http://editor/api/inventory", {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
            "x-shopping-owner": owner,
          },
          body: JSON.stringify({ add: ["lemons", "heavy cream"] }),
        }),
      );
    expect((await put(sessionKeyOf("user-a"))).status).toBe(409);
    const mine = await put(sessionKeyOf("user-b"));
    expect((await mine.json()).added).toEqual(["lemons", "heavy cream"]);
    expect((await subjects())[0]).toBe(
      "Update inventory: +lemons +heavy cream",
    );
  });

  it("a header with no session signed in is refused", async () => {
    const token = await mint();
    const refused = await call(
      "POST",
      { items: ["paper towels"] },
      token,
      sessionKeyOf("user-a"),
    );
    expect(refused.status).toBe(409);
  });
});

describe("POST /api/shopping with a device's ids (64d, D2)", () => {
  it("adds a line under the id it carries, and a replay adds nothing", async () => {
    const token = await mint();
    const lemons = id();
    const first = await call(
      "POST",
      { items: [{ id: lemons, text: "2 lemons" }, "paper towels"] },
      token,
    );
    expect(first.status).toBe(200);
    const added = await first.json();
    expect(added.changed).toBe(true);
    expect(added.added[0]).toEqual({
      id: lemons,
      text: "2 lemons",
      manual: true,
    });
    expect(added.items).toHaveLength(2);

    /* The answer was lost on the way: the phone sends it again. */
    const again = await call(
      "POST",
      { items: [{ id: lemons, text: "2 lemons" }] },
      token,
    );
    expect(again.status).toBe(200);
    const replayed = await again.json();
    expect(replayed.changed).toBe(false);
    expect(replayed.added).toEqual([]);
    expect(replayed.existing).toEqual([lemons]);
    expect(replayed.items).toHaveLength(2);
    expect(
      (await subjects()).filter((s) => s.startsWith("Update shopping list")),
    ).toEqual(["Update shopping list: +2 lemons +paper towels"]);
  });

  it("an id in capitals is the same id", async () => {
    const token = await mint();
    const lemons = id();
    await call("POST", { items: [{ id: lemons, text: "2 lemons" }] }, token);
    const again = await call(
      "POST",
      { items: [{ id: lemons.toUpperCase(), text: "2 lemons" }] },
      token,
    );
    expect((await again.json()).existing).toEqual([lemons]);
  });

  it("does not put back a line removed since it landed: removal wins (D3)", async () => {
    const token = await mint();
    const lemons = id();
    const towels = id();
    await call(
      "POST",
      {
        items: [
          { id: lemons, text: "2 lemons" },
          { id: towels, text: "paper towels" },
        ],
      },
      token,
    );
    /* Another device clears the lemons. */
    const removed = await call("PATCH", { remove: [lemons] }, token);
    expect((await removed.json()).removed).toEqual([lemons]);

    /* This one replays its add, and adds a new line with it. */
    const eggs = id();
    const replay = await call(
      "POST",
      {
        items: [
          { id: lemons, text: "2 lemons" },
          { id: towels, text: "paper towels" },
          { id: eggs, text: "eggs" },
        ],
      },
      token,
    );
    const body = await replay.json();
    expect(body.gone).toEqual([lemons]);
    expect(body.existing).toEqual([towels]);
    expect(body.added.map((item: { id: string }) => item.id)).toEqual([eggs]);
    expect(body.items.map((item: { text: string }) => item.text)).toEqual([
      "paper towels",
      "eggs",
    ]);
    expect((await subjects())[0]).toBe("Update shopping list: +eggs");
  });

  it("refuses an id that is no ULID, and the same id twice", async () => {
    const token = await mint();
    const bad = await call(
      "POST",
      { items: [{ id: "../etc", text: "eggs" }] },
      token,
    );
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe("validation");
    const lemons = id();
    const twice = await call(
      "POST",
      {
        items: [
          { id: lemons, text: "2 lemons" },
          { id: lemons, text: "3 lemons" },
        ],
      },
      token,
    );
    expect(twice.status).toBe(400);
  });

  it("answers 401 signed out, and writes nothing", async () => {
    const response = await call("POST", {
      items: [{ id: id(), text: "eggs" }],
    });
    expect(response.status).toBe(401);
    expect(
      (await subjects()).filter((s) => s.startsWith("Update shopping list")),
    ).toEqual([]);
  });
});

describe("the CLI's --id (64d, D2)", () => {
  it("names each line's id, in order, and a second run adds nothing", async () => {
    const { shoppingCommands } =
      await import("../websites/recipe-website/editor/cli/commands/shopping");
    const add = shoppingCommands.add;
    const backend = {
      addToShopping: (raw: unknown) =>
        addToShopping(
          {
            contentDirectory,
            author: { name: "CLI", email: "cli@test.local" },
          },
          raw,
        ),
    };
    const ids = [id(), id()];
    const run = () =>
      add.run({
        backend: backend as never,
        positionals: ["2 lemons", "eggs"],
        options: { id: ids },
      } as never);
    const first = (await run()) as { added: { id: string }[] };
    expect(first.added.map((item) => item.id)).toEqual(ids);
    const second = await run();
    expect(add.format!(second as never)).toContain(
      `Already on the list: ${ids.join(", ")}`,
    );
    expect(() =>
      add.run({
        backend: backend as never,
        positionals: ["2 lemons", "eggs"],
        options: { id: [ids[0]] },
      } as never),
    ).toThrow("--id names one id per line");
  });
});
