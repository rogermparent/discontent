import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compareSync } from "bcrypt";
import { afterEach, beforeEach, expect, it } from "vitest";

/*
 * The first thing a new portfolio needs is somebody who can sign in. The script
 * is plain JavaScript run by node, so nothing else checks that it even loads.
 */
const editor = resolve(__dirname, "../websites/portfolio/editor");
let content: string;

beforeEach(() => {
  content = mkdtempSync(join(tmpdir(), "portfolio-user-"));
});
afterEach(() => rmSync(content, { recursive: true, force: true }));

it("makes the user the editor signs in with", async () => {
  const child = spawn(process.execPath, ["scripts/create-user.mjs"], {
    cwd: editor,
    env: { ...process.env, CONTENT_DIRECTORY: content },
  });
  // Each answer waits for its question, as a person's would.
  const answers = ["someone@example.com\n", "a long password\n"];
  let errors = "";
  child.stdout.on("data", (text) => {
    if (String(text).includes("Enter a")) child.stdin.write(answers.shift()!);
  });
  child.stderr.on("data", (text) => (errors += text));
  const [status] = await once(child, "close");
  expect(errors).toBe("");
  expect(status).toBe(0);
  const user = JSON.parse(
    readFileSync(join(content, "users", "someone@example.com"), "utf8"),
  );
  expect(user.email).toBe("someone@example.com");
  expect(compareSync("a long password", user.password)).toBe(true);
});
