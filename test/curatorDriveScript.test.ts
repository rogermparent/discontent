// @vitest-environment node
//
// 53e: `drive.sh` (the curator-drive skill's helper) says why the editor
// refused a call. A note with markup answered only "POST … answered 400"
// (51e e04 refuses markup); now the route's error — its code, message and
// each issue — is printed, and nothing goes to stdout for a caller's jq.
// The 400 is the note route's own: the real schema's refusal through the
// real `errorResponse`, served on 127.0.0.1.

import { execFile, spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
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
