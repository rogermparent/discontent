// @vitest-environment node
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  pushKeysCommand,
  withPushKeys,
  writePushKeys,
} from "../websites/recipe-website/editor/cli/commands/pushKeys";

/*
 * 69n: `recipes push-keys` writes the three variables into an env file
 * (mode 600), keeps the file's other lines, never prints the private key,
 * and leaves keys already there alone unless --replace.
 */
let dir: string;
let n = 0;
const generate = () => {
  n += 1;
  return { publicKey: `PUBLIC${n}`, privateKey: `SECRETVALUE${n}` };
};

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "push-keys-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("push-keys", () => {
  it("writes the three variables, mode 600, keeping the file's lines", async () => {
    const file = path.join(dir, "workstation.env");
    writeFileSync(file, "PORT=3000\nCONTENT_DIRECTORY=/x\n");
    const result = await writePushKeys({
      file,
      subject: "mailto:cook@example.com",
      generate,
    });
    const text = readFileSync(file, "utf8");
    expect(text).toBe(
      [
        "PORT=3000",
        "CONTENT_DIRECTORY=/x",
        "# Push notifications (69n): pnpm recipes push-keys",
        `RECIPE_PUSH_VAPID_PUBLIC_KEY=PUBLIC${n}`,
        `RECIPE_PUSH_VAPID_PRIVATE_KEY=SECRETVALUE${n}`,
        "RECIPE_PUSH_SUBJECT=mailto:cook@example.com",
        "",
      ].join("\n"),
    );
    expect(statSync(file).mode & 0o777).toBe(0o600);
    /* The variable's name is said; its value never. */
    expect(JSON.stringify(result)).not.toContain("SECRETVALUE");
    expect(pushKeysCommand.format(result)).not.toContain("SECRETVALUE");
    expect(pushKeysCommand.format(result)).toContain(`PUBLIC${n}`);
  });

  it("leaves keys already there alone unless --replace", async () => {
    const file = path.join(dir, "uraninite.env");
    await writePushKeys({ file, subject: "mailto:a@b.co", generate });
    const before = readFileSync(file, "utf8");
    await expect(
      writePushKeys({ file, subject: "mailto:a@b.co", generate }),
    ).rejects.toThrow(/already has push keys/);
    expect(readFileSync(file, "utf8")).toBe(before);
    const replaced = await writePushKeys({
      file,
      subject: "https://recipes.example",
      replace: true,
      generate,
    });
    expect(replaced.replaced).toBe(true);
    const text = readFileSync(file, "utf8");
    expect(text.match(/RECIPE_PUSH_VAPID_PRIVATE_KEY=/g)).toHaveLength(1);
    expect(text.match(/# Push notifications/g)).toHaveLength(1);
    expect(text).toContain("RECIPE_PUSH_SUBJECT=https://recipes.example");
  });

  it("refuses a subject a push service would not take", async () => {
    await expect(
      writePushKeys({
        file: path.join(dir, "x.env"),
        subject: "cook@example.com",
        generate,
      }),
    ).rejects.toThrow(/--subject/);
  });

  it("makes a real key pair of the right shape by default", async () => {
    const file = path.join(dir, "real.env");
    const result = await writePushKeys({ file, subject: "mailto:a@b.co" });
    expect(result.publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/);
    const text = readFileSync(file, "utf8");
    expect(text).toMatch(/^RECIPE_PUSH_VAPID_PRIVATE_KEY=[A-Za-z0-9_-]{43}$/m);
  });

  it("rewrites `export` lines too", () => {
    expect(
      withPushKeys("export RECIPE_PUSH_SUBJECT=old\nA=1\n", {
        RECIPE_PUSH_SUBJECT: "new",
      }),
    ).toBe(
      "A=1\n# Push notifications (69n): pnpm recipes push-keys\nRECIPE_PUSH_SUBJECT=new\n",
    );
  });
});
