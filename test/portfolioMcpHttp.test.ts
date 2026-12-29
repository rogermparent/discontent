// @vitest-environment node
//
// `POST /api/mcp` on the portfolio editor: who gets in, what each token is
// offered, and that a write redraws the editor's pages. Next's cache calls are
// stubbed; everything else is the route's own, on a made-up portfolio.

import { mkdtemp, outputFile, pathExists, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { revalidatePath } from "next/cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
  addTokenToUser,
  readUser,
  writeUser,
  type TokenScope,
} from "@discontent/auth/users";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { TOOL_NAMES } from "../websites/portfolio/editor/mcp/registry";
import { run as token } from "../websites/portfolio/editor/scripts/token";
import * as route from "../websites/portfolio/editor/src/app/api/mcp/route";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
  unstable_cache: (read: unknown) => read,
}));

const EMAIL = "jane@example.com";
const URL_ = "http://editor.example/api/mcp";

let content: string;
const clients: Client[] = [];

beforeEach(async () => {
  content = await mkdtemp(join(tmpdir(), "portfolio-http-"));
  vi.stubEnv("CONTENT_DIRECTORY", content);
  vi.stubEnv("SETTINGS_DIRECTORY", join(content, "settings"));
  vi.mocked(revalidatePath).mockClear();
  await writeUser(content, { email: EMAIL, password: "hash" });
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await closeCachedEnvironments();
  vi.unstubAllEnvs();
  await rm(content, { recursive: true, force: true });
});

const mint = (scope: TokenScope) =>
  addTokenToUser(content, EMAIL, "test", { scope, prefix: "pfl" });

/** A request that writes, if it is let in. */
const post = (headers: Record<string, string>) =>
  route.POST(
    new Request(URL_, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...headers,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "page_create",
          arguments: { page: { name: "Hello", content: "" } },
        },
      }),
    }),
  );

async function connect(bearer: string) {
  const client = new Client({ name: "portfolio-http-test", version: "0" });
  clients.push(client);
  await client.connect(
    new StreamableHTTPClientTransport(new URL(URL_), {
      requestInit: { headers: { authorization: `Bearer ${bearer}` } },
      fetch: (url, init) => {
        const request = new Request(url, init);
        return request.method === "POST"
          ? route.POST(request)
          : Promise.resolve(new Response(null, { status: 405 }));
      },
    }),
  );
  return client;
}

describe("who gets in", () => {
  const wrote = () => pathExists(join(content, "pages"));

  it("is nobody without a token this editor made", async () => {
    const good = await mint("write");
    const last = good.at(-1) === "A" ? "B" : "A";
    for (const headers of [
      {},
      /* A session alone: another site could make a browser send that. */
      { cookie: "portfolio-editor.session_token=anything" },
      { authorization: "Bearer " },
      { authorization: `Basic ${good}` },
      { authorization: `Bearer ${good.slice(0, -1)}${last}` },
      { authorization: `Bearer pfl_00000000_${"a".repeat(43)}` },
    ]) {
      const response = await post(headers as Record<string, string>);
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toMatchObject({
        error: { code: "unauthenticated" },
      });
    }
    expect(await wrote()).toBe(false);
  });

  it("ends the moment a token is revoked, or its user is gone", async () => {
    const first = await mint("write");
    expect((await post({ authorization: `Bearer ${first}` })).status).toBe(200);
    await token([
      "revoke",
      "-e",
      EMAIL,
      "--id",
      first.split("_")[1],
      "--content-dir",
      content,
    ]);
    expect((await post({ authorization: `Bearer ${first}` })).status).toBe(401);

    const second = await mint("write");
    await rm(join(content, "users", EMAIL));
    expect((await post({ authorization: `Bearer ${second}` })).status).toBe(
      401,
    );
  });

  it("answers POST and nothing else", () => {
    expect(
      ["GET", "PUT", "PATCH", "DELETE", "OPTIONS"].filter(
        (name) => name in route,
      ),
    ).toEqual([]);
  });
});

describe("what a token can do", () => {
  it("reads and never writes, when that is all it was made for", async () => {
    const bearer = await mint("read");
    const client = await connect(bearer);
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name)).toEqual(
      TOOL_NAMES.filter((name) => /_(list|get)$/.test(name)),
    );
    const response = await post({ authorization: `Bearer ${bearer}` });
    expect(await response.text()).not.toContain('"slug":"hello"');
    expect(await pathExists(join(content, "pages/data/hello"))).toBe(false);
  });

  it("writes, and redraws what the editor had drawn", async () => {
    const client = await connect(await mint("write"));
    await client.callTool({ name: "project_list", arguments: {} });
    expect(revalidatePath).not.toHaveBeenCalled();
    const made = await client.callTool({
      name: "project_create",
      arguments: { project: { name: "Alpha" } },
    });
    expect(made.structuredContent).toMatchObject({ slug: "alpha" });
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
    await client.callTool({
      name: "site_set",
      arguments: { patch: { title: "Jane" } },
    });
    const site = await client.callTool({ name: "site_get", arguments: {} });
    expect(site.structuredContent).toEqual({ title: "Jane" });
  });

  it("can't name a file on the editor's machine", async () => {
    await outputFile(join(content, "x.png"), "x");
    const client = await connect(await mint("write"));
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name)).toEqual(
      TOOL_NAMES.filter((name) => name !== "project_set_image"),
    );
  });
});

describe("pnpm token", () => {
  const at = (...argv: string[]) =>
    token([...argv, "-e", EMAIL, "--content-dir", content]);

  it("shows a token once and keeps only its hash", async () => {
    const said = await at("create", "-n", "laptop", "--read-only");
    const [made] = said.split("\n");
    expect(made).toMatch(/^pfl_[0-9a-f]{8}_[A-Za-z0-9_-]{43}$/);
    const [, id, secret] = /^pfl_([0-9a-f]{8})_(.+)$/.exec(made)!;
    const user = JSON.stringify(await readUser(content, EMAIL));
    expect(user).toContain(id);
    expect(user).not.toContain(secret);
    expect(user).toContain('"password":"hash"');
    const listed = await at("list");
    expect(listed).toContain(`${id}  read`);
    expect(listed).not.toContain(secret);
  });

  it("says so when there is no such user or token", async () => {
    await expect(at("revoke", "--id", "00000000")).rejects.toThrow(/no token/);
    await expect(
      token([
        "create",
        "-e",
        "no@example.com",
        "-n",
        "x",
        "--content-dir",
        content,
      ]),
    ).rejects.toThrow(/No user/);
  });
});
