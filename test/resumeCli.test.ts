// @vitest-environment node
//
// `pnpm resumes` and the resume MCP server as the processes they are: which
// folder they work on, what lands on which stream, and the exit codes.

import { execa } from "execa";
import { mkdir, mkdtemp, outputFile, outputJson, rm } from "fs-extra";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

import { parseAuthor, resolveTarget } from "@discontent/content-tools/target";

import { TOOL_NAMES } from "../websites/resume-builder/src/mcp/registry";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TIMEOUT = 60_000;

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "resume-cli-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("which folder", () => {
  const app = () => join(root, "app");
  const at = (env: Record<string, string>, contentDir?: string) =>
    resolveTarget(
      { contentDir },
      {
        appDirectory: app(),
        prefix: "RESUME",
        env: { INIT_CWD: root, ...env },
      },
    ).contentDirectory;

  beforeEach(async () => {
    for (const name of ["app/content", "app/own", "named", "flag", "recipes"]) {
      await mkdir(join(root, name), { recursive: true });
    }
  });

  it("takes the flag, then its own variable, then the app's", async () => {
    expect(at({})).toBe(join(root, "app/content"));
    await outputFile(join(app(), ".env"), "CONTENT_DIRECTORY=own\n");
    expect(at({})).toBe(join(root, "app/own"));
    expect(at({ RESUME_CONTENT_DIRECTORY: "" })).toBe(join(root, "app/own"));
    expect(at({ RESUME_CONTENT_DIRECTORY: "named" })).toBe(join(root, "named"));
    expect(at({ RESUME_CONTENT_DIRECTORY: "named" }, "flag")).toBe(
      join(root, "flag"),
    );
  });

  it("never follows the shell's CONTENT_DIRECTORY, which is the recipes'", () => {
    expect(at({ CONTENT_DIRECTORY: join(root, "recipes") })).toBe(
      join(root, "app/content"),
    );
  });

  it("refuses a flag with nothing in it, instead of the real folder", () => {
    expect(() => at({}, "")).toThrow(/given nothing/);
  });

  it("refuses a folder that isn't there", () => {
    expect(() => at({}, "typo")).toThrow(/no folder at .*typo/);
  });

  it("reads an author, and refuses half of one", () => {
    expect(parseAuthor("Jane <jane@example.com>")).toEqual({
      name: "Jane",
      email: "jane@example.com",
    });
    expect(parseAuthor("")).toBeUndefined();
    expect(() => parseAuthor("Jane")).toThrow(/Name <email>/);
  });
});

describe("as processes", () => {
  const resumes = (args: string[], input?: string) =>
    execa("pnpm", ["--silent", "resumes", ...args], {
      cwd: REPO_ROOT,
      env: { RESUME_CONTENT_DIRECTORY: root },
      input,
      reject: false,
    });

  it(
    "creates, copies, shows and lists",
    async () => {
      const jane = { company: "Acme", job: "Engineer", phone: "555-0100" };
      const created = await resumes(["create", "-"], JSON.stringify(jane));
      expect(created.exitCode, created.stderr).toBe(0);

      const changes = join(root, "changes.json");
      await outputJson(changes, { company: "Globex", job: "Welder" });
      const copied = await resumes(["copy", "acme-engineer", changes]);
      expect(JSON.parse(copied.stdout)).toMatchObject({
        slug: "globex-welder",
      });

      const [shown, listed] = await Promise.all([
        resumes(["show", "globex-welder"]),
        resumes(["list"]),
      ]);
      expect(JSON.parse(shown.stdout).withheld).toEqual(["phone"]);
      expect(shown.stdout).not.toContain("555-0100");
      expect(JSON.parse(listed.stdout).total).toBe(2);
    },
    TIMEOUT,
  );

  it(
    "says what went wrong on stderr, with nothing on stdout",
    async () => {
      const [missing, unknown, notJson] = await Promise.all([
        resumes(["show", "nobody"]),
        resumes(["delete", "acme-engineer"]),
        resumes(["create", "-"], '{"phone": 555-0100'),
      ]);
      expect(missing).toMatchObject({ exitCode: 1, stdout: "" });
      expect(JSON.parse(missing.stderr).error.code).toBe("not_found");
      expect(unknown).toMatchObject({ exitCode: 2, stdout: "" });
      expect(notJson.exitCode).toBe(2);
      expect(notJson.stderr).not.toContain("555");
    },
    TIMEOUT,
  );

  it(
    "serves the tools over stdio, with only the protocol on stdout",
    async () => {
      const transport = new StdioClientTransport({
        command: "pnpm",
        args: ["--silent", "--filter", "resume-builder", "mcp"],
        cwd: REPO_ROOT,
        env: {
          PATH: process.env.PATH ?? "",
          HOME: process.env.HOME ?? "",
          RESUME_CONTENT_DIRECTORY: root,
          /* The recipes': it must make no difference. */
          CONTENT_DIRECTORY: join(root, "recipes"),
        },
        stderr: "pipe",
      });
      let stderr = "";
      transport.stderr?.on("data", (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      const client = new Client({ name: "resume-stdio-test", version: "0" });
      await client.connect(transport);
      try {
        const { tools } = await client.listTools();
        expect(tools.map(({ name }) => name)).toEqual([...TOOL_NAMES]);
        const made = await client.callTool({
          name: "resume_create",
          arguments: { resume: { company: "Acme", job: "Engineer" } },
        });
        expect(made.structuredContent, stderr).toMatchObject({
          slug: "acme-engineer",
        });
        expect(stderr).toContain(`resumes MCP: ${root}`);
      } finally {
        await client.close();
      }
    },
    TIMEOUT,
  );
});
