// @vitest-environment node
//
// 53e: `drive.sh` (the curator-drive skill's helper) says why the editor
// refused a call. A note with markup answered only "POST … answered 400"
// (51e e04 refuses markup); now the route's error — its code, message and
// each issue — is printed, and nothing goes to stdout for a caller's jq.
// The 400 is the note route's own: the real schema's refusal through the
// real `errorResponse`, served on 127.0.0.1.

import { execFile, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { errorResponse } from "../websites/recipe-website/editor/controller/curation/http";
import { parseInput } from "../websites/recipe-website/editor/controller/curation/schema";
import { ReviewNoteInputSchema } from "../websites/recipe-website/editor/controller/agent/reviewNotes";

const DRIVE = resolve(__dirname, "../.claude/skills/curator-drive/drive.sh");

/* drive.sh needs jq, curl and git; a machine without them skips. */
const tools = ["jq", "curl", "git"].every(
  (command) => spawnSync("sh", ["-c", `command -v ${command}`]).status === 0,
);

let dir: string;
let server: Server | undefined;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "drive-sh-"));
});

afterEach(async () => {
  await new Promise((done) => (server ? server.close(done) : done(undefined)));
  server = undefined;
  await rm(dir, { recursive: true, force: true });
});

/** One answer for every request; the server's origin. */
async function answering(status: number, type: string, body: string) {
  server = createServer((request, response) => {
    request.resume();
    request.on("end", () =>
      response.writeHead(status, { "content-type": type }).end(body),
    );
  });
  await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function drive(
  origin: string,
  args: string[],
  env: Record<string, string> = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((done) =>
    execFile(
      "bash",
      [DRIVE, ...args],
      {
        env: {
          ...process.env,
          HOME: dir,
          RECIPE_API_URL: origin,
          RECIPE_API_TOKEN: "test-token",
          ...env,
        },
      },
      (error, stdout, stderr) =>
        done({
          code: error ? ((error as { code?: number }).code ?? 1) : 0,
          stdout,
          stderr,
        }),
    ),
  );
}

describe.skipIf(!tools)("drive.sh says why a call was refused (53e)", () => {
  it("prints the note route's refusal of markup, not only its status", async () => {
    let refusal: Response | undefined;
    try {
      parseInput(ReviewNoteInputSchema, { verdict: "miss", text: "<b>no</b>" });
    } catch (error) {
      refusal = errorResponse(error);
    }
    expect(refusal?.status).toBe(400);
    const origin = await answering(
      400,
      "application/json",
      await refusal!.text(),
    );
    const file = join(dir, "note.txt");
    await writeFile(file, "<b>no</b>");
    const { code, stdout, stderr } = await drive(origin, [
      "note",
      "01M8NQHFVXWBG834E3ATGQNYHV",
      "miss",
      file,
    ]);
    expect(code).not.toBe(0);
    expect(stdout).toBe("");
    expect(stderr).toBe(
      "drive.sh: POST /api/agent/01M8NQHFVXWBG834E3ATGQNYHV/note answered 400: validation: Invalid input — text: A note is plain text: no HTML tags.\n",
    );
  });

  it("says a string error as it is, and only the status for a page", async () => {
    const plain = await answering(
      403,
      "application/json",
      JSON.stringify({ error: "a read token cannot write" }),
    );
    expect(
      (await drive(plain, ["notes", "01M8NQHFVXWBG834E3ATGQNYHV"])).stderr,
    ).toBe(
      "drive.sh: GET /api/agent/01M8NQHFVXWBG834E3ATGQNYHV/note answered 403: a read token cannot write\n",
    );
    await new Promise((done) => server!.close(done));
    const page = await answering(404, "text/html", "<!doctype html><p>no</p>");
    expect((await drive(page, ["notes", "01ABC"])).stderr).toBe(
      "drive.sh: GET /api/agent/01ABC/note answered 404\n",
    );
  });
});

/*
 * 53f: `drive.sh gpu` counts Ollama's own loaded models (its `/api/ps`
 * `size_vram`) as ours, not as another user: qwen3.5:9b left resident after
 * a run read as BUSY before. The VRAM reading is a file
 * (`DRIVE_VRAM_FILE`), Ollama a server on 127.0.0.1, parakeet a stand-in
 * `pgrep` on PATH.
 */
describe.skipIf(!tools)("drive.sh gpu (53f)", () => {
  const MIB = 1024 * 1024;

  async function gpu({
    usedMib,
    ollama,
    parakeet = false,
  }: {
    usedMib: number;
    /** Ollama's loaded models, MiB each; none: no Ollama answers. */
    ollama?: Record<string, number>;
    parakeet?: boolean;
  }) {
    const vram = join(dir, "mem_info_vram_used");
    await writeFile(vram, String(usedMib * MIB));
    const bin = join(dir, "bin");
    await mkdir(bin, { recursive: true });
    await writeFile(
      join(bin, "pgrep"),
      `#!/bin/sh\n[ "$*" = "-x parakeet-cli" ] && [ -n "$FAKE_PARAKEET" ]\n`,
      { mode: 0o755 },
    );
    const llm = ollama
      ? await answering(
          200,
          "application/json",
          JSON.stringify({
            models: Object.entries(ollama).map(([name, mib]) => ({
              name,
              size: mib * MIB,
              size_vram: mib * MIB,
            })),
          }),
        )
      : "http://127.0.0.1:9";
    return drive("http://127.0.0.1:9", ["gpu"], {
      DRIVE_VRAM_FILE: vram,
      RECIPE_LLM_URL: llm,
      PATH: `${bin}:${process.env.PATH}`,
      ...(parakeet ? { FAKE_PARAKEET: "1" } : {}),
    });
  }

  it("is free for a local run when only Ollama's own model holds the VRAM", async () => {
    const { code, stdout } = await gpu({
      usedMib: 7_400,
      ollama: { "qwen3.5:9b": 5_618 },
    });
    expect(code).toBe(0);
    expect(stdout).toBe(
      "VRAM in use: 7400 MiB — free for a local run (Ollama holds qwen3.5:9b 5618 MiB; 1782 MiB besides)\n",
    );
  });

  it("is BUSY while parakeet-cli transcribes, whatever Ollama holds", async () => {
    const { stdout } = await gpu({
      usedMib: 7_400,
      ollama: { "qwen3.5:9b": 5_618 },
      parakeet: true,
    });
    expect(stdout).toBe(
      "VRAM in use: 7400 MiB — BUSY: parakeet-cli is transcribing (Roger's lane: ask him; never pause it yourself)\n",
    );
  });

  it("is BUSY when VRAM besides Ollama's models is 2048 MiB or more", async () => {
    const { stdout } = await gpu({
      usedMib: 9_000,
      ollama: { "qwen3.5:9b": 5_618 },
    });
    expect(stdout).toBe(
      "VRAM in use: 9000 MiB — BUSY: 3382 MiB besides Ollama's (qwen3.5:9b 5618 MiB) (a local run wants under 2048 in use)\n",
    );
  });

  it("reads the VRAM alone when no Ollama answers", async () => {
    expect((await gpu({ usedMib: 900 })).stdout).toBe(
      "VRAM in use: 900 MiB — free enough for a local run\n",
    );
    expect((await gpu({ usedMib: 3_000 })).stdout).toBe(
      "VRAM in use: 3000 MiB — BUSY: 3000 MiB (a local run wants under 2048 in use)\n",
    );
  });
});

/* 53f: `drive.sh answer` says a run whose web searches all came back empty. */
describe.skipIf(!tools)("drive.sh answer when search is down (53f)", () => {
  it("ends with SEARCH DOWN and the engines", async () => {
    const origin = await answering(
      200,
      "application/json",
      JSON.stringify({
        meta: {
          result: {
            intent: { id: "online" },
            text: "Web search returned nothing for “pulled pork”.",
            outcome: {
              kind: "online",
              proposed: [],
              searchDown: true,
              unresponsive: [
                { engine: "duckduckgo", reason: "CAPTCHA" },
                { engine: "google cse" },
              ],
            },
          },
        },
      }),
    );
    const { code, stdout } = await drive(origin, ["answer", "01ABC"]);
    expect(code).toBe(0);
    expect(stdout).toContain("Web search returned nothing for “pulled pork”.");
    expect(stdout.trimEnd().split("\n").at(-1)).toBe(
      "SEARCH DOWN: every web search returned nothing; engines down: duckduckgo (CAPTCHA), google cse. A miss of the search service, not the curator: rerun later.",
    );
  });
});

/*
 * 57a: one ask per line. `drive.sh start <intent> -` reads the ask from
 * stdin with its lines kept, so each line runs as its own part; words given
 * as several arguments stay one line.
 */
describe.skipIf(!tools)("drive.sh start with one ask per line (57a)", () => {
  async function recording() {
    const bodies: unknown[] = [];
    server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        bodies.push(JSON.parse(body));
        response
          .writeHead(201, { "content-type": "application/json" })
          .end(JSON.stringify({ job: "01J", intent: { id: "plan" } }));
      });
    });
    await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
    return {
      bodies,
      origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    };
  }

  function piped(
    origin: string,
    args: string[],
    input: string,
  ): Promise<{ code: number; stderr: string }> {
    return new Promise((done) => {
      const child = execFile(
        "bash",
        [DRIVE, ...args],
        {
          env: {
            ...process.env,
            HOME: dir,
            RECIPE_API_URL: origin,
            RECIPE_API_TOKEN: "test-token",
          },
        },
        (error, _stdout, stderr) =>
          done({
            code: error ? ((error as { code?: number }).code ?? 1) : 0,
            stderr,
          }),
      );
      child.stdin?.end(input);
    });
  }

  it("posts the lines from stdin as one ask, and several words as one line", async () => {
    const { bodies, origin } = await recording();
    const lines =
      "take the turkey off the Thanksgiving plan\nput the pernil on the shopping list\nI bought eggs\n";
    expect((await piped(origin, ["start", "auto", "-"], lines)).code).toBe(0);
    expect(bodies[0]).toEqual({
      prompt:
        "take the turkey off the Thanksgiving plan\nput the pernil on the shopping list\nI bought eggs",
      intent: "auto",
      hold: true,
    });
    expect(
      (await drive(origin, ["start", "auto", "I bought", "eggs"])).code,
    ).toBe(0);
    expect(bodies[1]).toMatchObject({ prompt: "I bought eggs" });
    const empty = await piped(origin, ["start", "auto", "-"], " \n");
    expect(empty.code).not.toBe(0);
    expect(empty.stderr).toBe("drive.sh: no ask arrived on stdin\n");
    expect(bodies).toHaveLength(2);
  });
});
