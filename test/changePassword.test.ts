// @vitest-environment node
//
// 71h: Change password. The current one is asked for, the new one is stored
// as a bcrypt hash in the owner's user file and committed as they are, every
// other field (the API tokens) is kept, neither password is logged or
// committed, a commit that fails puts the old one back, and the action counts
// tries, ends the other sign-ins and says what it did. Temp dirs only.

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { simpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as authStub from "./stub_auth.js";
import { redirects, resetRedirects } from "./stub_navigation.js";
import {
  hashPassword,
  roundsFor,
  verifyPassword,
} from "../packages/auth/password";
import { createToken } from "../websites/recipe-website/editor/controller/account/tokens";
import {
  PasswordInputError,
  changePassword,
  readPasswordChange,
} from "../websites/recipe-website/editor/controller/account/password";
import { changePasswordAction } from "../websites/recipe-website/editor/controller/actions/account";
import {
  findUserByToken,
  readUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";
import { passwordProblems } from "../websites/recipe-website/editor/src/users/passwordRules";

const email = "owner@example.com";
const CURRENT = "old Password 1";
const NEXT = "new Password 2";

let contentDirectory: string;
let previousDirectory: string | undefined;

async function initRepo(password = CURRENT, rounds = 10) {
  const git = simpleGit({ baseDir: contentDirectory });
  await git.init();
  await git.addConfig("user.email", "editor@test.local");
  await git.addConfig("user.name", "Test Editor");
  await git.addConfig("commit.gpgsign", "false");
  await writeUser(contentDirectory, {
    email,
    password: await hashPassword(password, rounds),
  });
  await git.add(".");
  await git.commit("Initial commit");
  return git;
}

const userFile = () => readFile(join(contentDirectory, "users", email), "utf8");

async function signsIn(password: string) {
  const hash = (await readUser(contentDirectory, email))?.password;
  return verifyPassword({ hash, password });
}

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "password-71h-"));
  previousDirectory = process.env.CONTENT_DIRECTORY;
  process.env.CONTENT_DIRECTORY = contentDirectory;
});

afterEach(async () => {
  vi.restoreAllMocks();
  if (previousDirectory === undefined) delete process.env.CONTENT_DIRECTORY;
  else process.env.CONTENT_DIRECTORY = previousDirectory;
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("what a new password must be", () => {
  it("keeps create-user's rules, and bcrypt's length", () => {
    expect(passwordProblems(NEXT)).toEqual([]);
    expect(passwordProblems("short")).toHaveLength(3);
    expect(passwordProblems("lowercase only 1")).toEqual([
      "Password must contain at least one uppercase letter",
    ]);
    expect(passwordProblems(`Aa1${"x".repeat(69)}`)).toEqual([]);
    expect(passwordProblems(`Aa1${"x".repeat(70)}`)).toHaveLength(1);
    /* Bytes, not letters: bcrypt would drop the end of it unsaid. */
    expect(passwordProblems(`Aa1${"é".repeat(35)}`)).toHaveLength(1);
  });

  it("names the field that is wrong", () => {
    const field = (current: unknown, next: unknown, repeat: unknown) => {
      try {
        readPasswordChange({ current, next, repeat });
        return "none";
      } catch (error) {
        expect(error).toBeInstanceOf(PasswordInputError);
        return (error as PasswordInputError).field;
      }
    };
    expect(field(CURRENT, NEXT, NEXT)).toBe("none");
    expect(field("", NEXT, NEXT)).toBe("current");
    expect(field(null, NEXT, NEXT)).toBe("current");
    expect(field(CURRENT, "", "")).toBe("next");
    expect(field(CURRENT, "weak", "weak")).toBe("next");
    expect(field(CURRENT, CURRENT, CURRENT)).toBe("next");
    expect(field(CURRENT, NEXT, `${NEXT} `)).toBe("repeat");
  });

  it("never hashes at less than the old password's cost", async () => {
    expect(roundsFor(await hashPassword("x", 4))).toBe(10);
    expect(roundsFor(`$2b$12$${"a".repeat(53)}`)).toBe(12);
    expect(roundsFor("not a hash")).toBe(10);
  });
});

describe("changing it", () => {
  it("stores and commits the hash alone, and keeps the tokens", async () => {
    const git = await initRepo();
    const { token } = await createToken(contentDirectory, email, {
      name: "phone",
      scope: "read",
    });
    const logged = (["log", "info", "warn", "error"] as const).map((level) =>
      vi.spyOn(console, level),
    );
    expect(
      await changePassword(contentDirectory, email, {
        current: CURRENT,
        next: NEXT,
      }),
    ).toBe(true);

    expect(await signsIn(NEXT)).toBe(true);
    expect(await signsIn(CURRENT)).toBe(false);
    expect(await findUserByToken(contentDirectory, token)).toEqual({
      email,
      scope: "read",
    });

    expect((await git.status()).isClean()).toBe(true);
    const latest = (await git.log()).latest;
    expect(latest?.message).toBe("Change password");
    expect(latest?.author_email).toBe(email);
    const everywhere =
      String(await git.show(["HEAD"])) +
      (await userFile()) +
      JSON.stringify(logged.flatMap((spy) => spy.mock.calls));
    expect(everywhere).not.toContain(CURRENT);
    expect(everywhere).not.toContain(NEXT);
  });

  it("writes nothing for a wrong current password, or no such user", async () => {
    const git = await initRepo();
    const before = await userFile();
    const change = { current: "not it", next: NEXT };
    expect(await changePassword(contentDirectory, email, change)).toBe(false);
    expect(
      await changePassword(contentDirectory, "who@example.com", change),
    ).toBe(false);
    expect(await userFile()).toBe(before);
    expect((await git.log()).total).toBe(1);
  });

  it("puts the old password back when the commit fails", async () => {
    const git = await initRepo();
    const branch = (await git.revparse(["--abbrev-ref", "HEAD"])).trim();
    const lock = join(
      contentDirectory,
      ".git",
      "refs",
      "heads",
      `${branch}.lock`,
    );
    await writeFile(lock, "");
    await expect(
      changePassword(contentDirectory, email, { current: CURRENT, next: NEXT }),
    ).rejects.toThrow();
    await rm(lock, { force: true });
    expect(await signsIn(CURRENT)).toBe(true);
    expect((await git.status()).isClean()).toBe(true);
  });
});

describe("the action", () => {
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return data;
  };
  const RIGHT = { current: CURRENT, next: NEXT, repeat: NEXT };

  beforeEach(() => {
    resetRedirects();
    authStub.auth.mockResolvedValue({ user: { id: email, email } });
    authStub.signOutOtherSessions.mockReset().mockResolvedValue(2);
    authStub.currentPasswordRefusal.mockReset().mockResolvedValue(null);
    authStub.currentPasswordAccepted.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    authStub.auth.mockReset();
  });

  it("changes it, ends the other sign-ins, and goes back to the account page", async () => {
    await initRepo();
    await changePasswordAction({}, form(RIGHT));
    expect(await signsIn(NEXT)).toBe(true);
    expect(authStub.signOutOtherSessions).toHaveBeenCalledTimes(1);
    expect(authStub.currentPasswordAccepted).toHaveBeenCalledWith(email);
    expect(redirects).toEqual(["/settings/account?password=changed"]);
  });

  it("says a wrong current password, having counted the try", async () => {
    await initRepo();
    expect(
      await changePasswordAction({}, form({ ...RIGHT, current: "not it" })),
    ).toEqual({
      error: "That isn't your current password.",
      field: "current",
    });
    expect(authStub.currentPasswordRefusal).toHaveBeenCalledWith(email);
    expect(authStub.signOutOtherSessions).not.toHaveBeenCalled();
    expect(authStub.currentPasswordAccepted).not.toHaveBeenCalled();
    expect(redirects).toEqual([]);
    expect(await signsIn(CURRENT)).toBe(true);
  });

  it("refuses even the right one after too many tries", async () => {
    await initRepo();
    authStub.currentPasswordRefusal.mockResolvedValue("Too many.");
    expect(await changePasswordAction({}, form(RIGHT))).toEqual({
      error: "Too many.",
    });
    expect(await signsIn(CURRENT)).toBe(true);
  });

  it("counts no try for a new password that can't be used, and none signed out", async () => {
    await initRepo();
    expect(
      await changePasswordAction({}, form({ ...RIGHT, repeat: "other" })),
    ).toEqual({ error: "The two new passwords differ.", field: "repeat" });
    expect(authStub.currentPasswordRefusal).not.toHaveBeenCalled();
    authStub.auth.mockResolvedValue(null);
    expect(await changePasswordAction({}, form(RIGHT))).toEqual({
      error: "Sign in first.",
    });
    expect(await signsIn(CURRENT)).toBe(true);
  });

  it("says so when the password changed and the other devices stayed", async () => {
    await initRepo();
    vi.spyOn(console, "error").mockImplementation(() => {});
    authStub.signOutOtherSessions.mockRejectedValue(new Error("MDB"));
    await changePasswordAction({}, form(RIGHT));
    expect(await signsIn(NEXT)).toBe(true);
    expect(redirects).toEqual([
      "/settings/account?password=changed-devices-left",
    ]);
  });
});
