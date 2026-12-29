// @vitest-environment node
//
// Account links: an invite makes an account and a reset replaces a password,
// once each, committed, with no token or password in the store, the history or
// a log. A used, cancelled, replaced, late or wrong link does nothing. Temp
// dirs only.

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { simpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as authStub from "./stub_auth.js";
import { redirects, resetRedirects } from "./stub_navigation.js";
import { LINK_RATE } from "../packages/auth/limits";
import { cancelAccountLink, listAccountLinks } from "../packages/auth/links";
import { hashPassword, verifyPassword } from "../packages/auth/password";
import {
  closeAuthStorages,
  lmdbSecondaryStorage,
  type AuthStorage,
} from "../packages/auth/storage";
import { createToken } from "../websites/recipe-website/editor/controller/account/tokens";
import {
  makeLink,
  openLink,
  redeemLink,
} from "../websites/recipe-website/editor/controller/account/accountLinks";
import {
  accountEmail,
  createAccount,
} from "../websites/recipe-website/editor/controller/account/accounts";
import { changePassword } from "../websites/recipe-website/editor/controller/account/password";
import {
  cancelLinkAction,
  makeLinkAction,
  openLinkAction,
  redeemLinkAction,
} from "../websites/recipe-website/editor/controller/actions/accountLinks";
import {
  findUserByToken,
  readUser,
  writeUser,
} from "../websites/recipe-website/editor/src/users";

const owner = "owner@example.com";
const guest = "guest@example.com";
const CURRENT = "old Password 1";
const NEXT = "new Password 2";
const DAY = 86_400_000;

let root: string;
let content: string;
let clock: number;
let store: AuthStorage;
let git: ReturnType<typeof simpleGit>;
let previousDirectory: string | undefined;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "account-links-"));
  content = join(root, "content");
  previousDirectory = process.env.CONTENT_DIRECTORY;
  process.env.CONTENT_DIRECTORY = content;
  clock = Date.now();
  store = lmdbSecondaryStorage(join(root, "auth"), { now: () => clock });
  await writeUser(content, {
    email: owner,
    password: await hashPassword(CURRENT, 4),
  });
  git = simpleGit({ baseDir: content });
  await git.init();
  await git.addConfig("user.email", "editor@test.local");
  await git.addConfig("user.name", "Test Editor");
  await git.addConfig("commit.gpgsign", "false");
  await git.add(".");
  await git.commit("Initial commit");
});

afterEach(async () => {
  vi.restoreAllMocks();
  if (previousDirectory === undefined) delete process.env.CONTENT_DIRECTORY;
  else process.env.CONTENT_DIRECTORY = previousDirectory;
  await closeAuthStorages();
  await rm(root, { recursive: true, force: true });
});

const make = async (kind: "invite" | "reset", email: string) => {
  const { path, link } = await makeLink(content, store, {
    kind,
    email,
    madeBy: owner,
  });
  return { token: path.split("#")[1], path, link };
};
const redeem = (token: unknown, dropTokens = false) =>
  redeemLink(content, store, token, { password: NEXT, dropTokens });

async function signsIn(email: string, password: string) {
  const hash = (await readUser(content, email))?.password;
  return verifyPassword({ hash, password });
}

/** Commits can't land while `HEAD`'s branch is locked. */
async function branchLock() {
  const branch = (await git.revparse(["--abbrev-ref", "HEAD"])).trim();
  return join(content, ".git", "refs", "heads", `${branch}.lock`);
}

describe("an invite", () => {
  it("makes the account once, committed, and leaks nothing", async () => {
    const logged = (["log", "info", "warn", "error"] as const).map((level) =>
      vi.spyOn(console, level),
    );
    const { token, path, link } = await make("invite", " Guest@Example.com ");
    expect(path).toBe(`/account-link#${token}`);
    expect(link).toMatchObject({ kind: "invite", email: guest, madeBy: owner });
    /* All of it: the secret can have a "_" of its own. */
    const secret = token.slice(token.indexOf("_") + 1);
    expect(
      (await readFile(join(root, "auth", "data.mdb"))).includes(secret),
    ).toBe(false);
    expect(JSON.stringify(await listAccountLinks(store))).not.toMatch(/hash/);

    /* Opening it, as often as you like, uses nothing up. */
    for (let time = 0; time < 2; time += 1) {
      expect(await openLink(content, store, token)).toMatchObject({
        kind: "invite",
        email: guest,
        tokens: 0,
      });
    }
    expect(await redeem(token)).toMatchObject({ email: guest, userId: guest });
    expect(await signsIn(guest, NEXT)).toBe(true);
    expect((await git.status()).isClean()).toBe(true);
    expect((await git.log()).latest?.message).toBe("Add an account");

    expect(await openLink(content, store, token)).toBeNull();
    expect(await redeem(token)).toBeNull();
    expect(await listAccountLinks(store)).toEqual([]);
    const everywhere =
      String(await git.raw(["log", "-p"])) +
      JSON.stringify(logged.flatMap((spy) => spy.mock.calls));
    expect(everywhere).not.toContain(secret);
    expect(everywhere).not.toContain(NEXT);
  });

  it("makes one account when two people press at once", async () => {
    const { token } = await make("invite", guest);
    const answers = await Promise.all([redeem(token), redeem(token)]);
    expect(answers.filter(Boolean)).toHaveLength(1);
    expect((await git.log()).total).toBe(2);
  });

  it("does nothing once the email has an account another way", async () => {
    const { token } = await make("invite", guest);
    await createAccount(content, { email: guest, passwordHash: "theirs" });
    expect(await openLink(content, store, token)).toBeNull();
    expect(await redeem(token)).toBeNull();
    expect((await readUser(content, guest))?.password).toBe("theirs");
  });

  it("isn't made for an email that has an account, or isn't one", async () => {
    await expect(make("invite", owner.toUpperCase())).rejects.toThrow(
      /already has an account/,
    );
    for (const bad of ["", "guest", "a@b", "../x@y.z", ".x@y.z", "a b@c.d"]) {
      expect(() => accountEmail(bad)).toThrow();
    }
  });
});

describe("a link that no longer works", () => {
  it("runs out: 7 days for an invite, 24 hours for a reset", async () => {
    const invite = (await make("invite", guest)).token;
    const reset = (await make("reset", owner)).token;
    clock += DAY - 1000;
    expect(await openLink(content, store, reset)).not.toBeNull();
    clock += 2000;
    expect(await redeem(reset)).toBeNull();
    expect(await openLink(content, store, invite)).not.toBeNull();
    clock += 6 * DAY;
    expect(await redeem(invite)).toBeNull();
    expect(await signsIn(owner, CURRENT)).toBe(true);
  });

  it("is cancelled, or replaced by a newer one", async () => {
    const first = await make("invite", guest);
    const second = await make("invite", guest);
    expect(await openLink(content, store, first.token)).toBeNull();
    expect(await cancelAccountLink(store, second.link.id)).toBe(true);
    expect(await cancelAccountLink(store, second.link.id)).toBe(false);
    expect(await redeem(second.token)).toBeNull();
  });

  it("has a wrong secret, or isn't a link at all", async () => {
    const { token } = await make("reset", owner);
    const other = `${token.split("_")[0]}_${"A".repeat(43)}`;
    for (const bad of [other, "", "x", null, undefined, 7, `${token}x`]) {
      expect(await openLink(content, store, bad)).toBeNull();
      expect(await redeem(bad)).toBeNull();
    }
    expect(await openLink(content, store, token)).not.toBeNull();
  });
});

describe("a reset", () => {
  it("replaces the password, ends older sign-ins, and keeps the tokens", async () => {
    const { token: api } = await createToken(content, owner, {
      name: "phone",
      scope: "read",
    });
    const { token } = await make("reset", owner);
    expect((await openLink(content, store, token))?.tokens).toBe(1);
    const before = Date.now();
    expect(await redeem(token)).toMatchObject({ kind: "reset", userId: owner });
    expect(await signsIn(owner, NEXT)).toBe(true);
    expect(await signsIn(owner, CURRENT)).toBe(false);
    expect(await findUserByToken(content, api)).not.toBeNull();
    const user = await readUser(content, owner);
    expect(Date.parse(user!.signedOutBefore!)).toBeGreaterThanOrEqual(before);
    expect((await git.status()).isClean()).toBe(true);
    expect((await git.log()).latest?.message).toBe("Reset a password");
  });

  it("drops the tokens when asked", async () => {
    const { token: api } = await createToken(content, owner, {
      name: "phone",
      scope: "write",
    });
    await redeem((await make("reset", owner)).token, true);
    expect(await findUserByToken(content, api)).toBeNull();
  });

  it("stops working when the password changes first", async () => {
    const { token } = await make("reset", owner);
    await changePassword(content, owner, {
      current: CURRENT,
      next: "third Password 3",
    });
    expect(await openLink(content, store, token)).toBeNull();
    expect(await redeem(token)).toBeNull();
  });

  it("isn't made for an email with no account", async () => {
    await expect(make("reset", guest)).rejects.toThrow(/no account/);
  });
});

describe("a save that fails", () => {
  it("leaves nothing behind, and the link still works", async () => {
    const invite = (await make("invite", guest)).token;
    const reset = (await make("reset", owner)).token;
    const lock = await branchLock();
    await writeFile(lock, "");
    await expect(redeem(invite)).rejects.toThrow();
    await expect(redeem(reset)).rejects.toThrow();
    await rm(lock, { force: true });
    expect(await readUser(content, guest)).toBeNull();
    expect(await signsIn(owner, CURRENT)).toBe(true);
    expect((await git.status()).isClean()).toBe(true);
    expect(await redeem(invite)).not.toBeNull();
    expect(await redeem(reset)).not.toBeNull();
  });
});

describe("the actions", () => {
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return data;
  };
  const invite = (fields: Record<string, string> = {}) =>
    makeLinkAction(
      {},
      form({ kind: "invite", email: guest, password: CURRENT, ...fields }),
    );

  beforeEach(() => {
    resetRedirects();
    authStub.auth.mockResolvedValue({ user: { id: owner, email: owner } });
    authStub.accountLinkStore.mockImplementation(() => store);
    authStub.currentPasswordRefusal.mockReset().mockResolvedValue(null);
    authStub.currentPasswordAccepted.mockReset().mockResolvedValue(undefined);
    authStub.endSignIns.mockReset().mockResolvedValue(undefined);
    authStub.signInWithPassword.mockReset().mockResolvedValue({ error: "x" });
  });
  afterEach(() => {
    authStub.auth.mockReset();
    authStub.accountLinkStore.mockReset();
  });

  it("makes a link only for someone signed in who knows their password", async () => {
    expect(await invite({ password: "" })).toMatchObject({ field: "password" });
    expect(await invite({ password: "not it" })).toEqual({
      error: "That isn't your password.",
      field: "password",
      email: guest,
    });
    expect(authStub.currentPasswordRefusal).toHaveBeenCalledTimes(1);
    authStub.currentPasswordRefusal.mockResolvedValueOnce("Too many.");
    expect(await invite()).toEqual({ error: "Too many.", email: guest });
    authStub.auth.mockResolvedValueOnce(null);
    expect(await invite()).toEqual({ error: "Sign in first." });
    expect(await listAccountLinks(store)).toEqual([]);

    expect((await invite()).path).toMatch(/^\/account-link#/);
    expect(await invite({ email: owner })).toMatchObject({ field: "email" });
  });

  it("cancels one only for someone signed in", async () => {
    const { link } = await make("invite", guest);
    authStub.auth.mockResolvedValueOnce(null);
    await cancelLinkAction(form({ id: link.id }));
    expect(await listAccountLinks(store)).toHaveLength(1);
    await cancelLinkAction(form({ id: link.id }));
    expect(await listAccountLinks(store)).toEqual([]);
  });

  it("says the same for every link that doesn't work", async () => {
    const gone = { gone: true };
    const fields = { next: NEXT, repeat: NEXT };
    const { token } = await make("reset", owner);
    await redeem(token);
    for (const bad of [token, "", `${"0".repeat(16)}_${"A".repeat(43)}`]) {
      expect(await openLinkAction(form({ token: bad }))).toEqual(gone);
      expect(
        await redeemLinkAction({}, form({ token: bad, ...fields })),
      ).toEqual(gone);
    }
  });

  it("uses a link, ends the old sign-ins and signs this browser in", async () => {
    const { token } = await make("reset", owner);
    expect(await openLinkAction(form({ token }))).toEqual({
      link: { kind: "reset", email: owner, tokens: 0 },
    });
    expect(
      await redeemLinkAction({}, form({ token, next: "weak", repeat: "weak" })),
    ).toMatchObject({ field: "next" });
    expect(
      await redeemLinkAction({}, form({ token, next: NEXT, repeat: "other" })),
    ).toMatchObject({ field: "repeat" });

    authStub.auth.mockResolvedValue(null);
    await redeemLinkAction(
      {},
      form({ token, next: NEXT, repeat: NEXT, remember: "on" }),
    );
    expect(authStub.endSignIns).toHaveBeenCalledWith(owner);
    const signedIn = authStub.signInWithPassword.mock.calls[0][1];
    expect(Object.fromEntries(signedIn)).toEqual({
      email: owner,
      password: NEXT,
      redirectTo: "/",
      remember: "on",
    });
    /* The sign-in here failed: said on the sign-in page. */
    expect(redirects).toEqual(["/login?account=ready"]);
  });

  it("slows down someone trying many", async () => {
    for (let time = 0; time < LINK_RATE.max; time += 1) {
      expect(await openLinkAction(form({ token: "x" }))).toEqual({
        gone: true,
      });
    }
    expect(await openLinkAction(form({ token: "x" }))).toHaveProperty("error");
    clock += LINK_RATE.window * 1000 + 1;
    expect(await openLinkAction(form({ token: "x" }))).toEqual({ gone: true });
  });
});
