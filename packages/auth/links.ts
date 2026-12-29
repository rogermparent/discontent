import { createHash, randomBytes } from "node:crypto";
import type { AuthStorage } from "./storage";
import { digestsMatch, hashSecret } from "./users";

/**
 * Account links: a one-time link that lets someone new make an account
 * (`invite`), or someone who forgot their password choose another (`reset`).
 *
 * **Where a link is kept: on the editor that made it**, in the store the
 * sessions are in (`<settings>/auth`, `storage.ts`), and never in the content.
 * What the link *does* is a change to the user file, which syncs; the link
 * itself doesn't, for two reasons. Two editors that each had it could each
 * accept it before they next synced, so "works once" would be a hope. And a
 * link is good for a few days, while a committed file is there for ever. The
 * address in the link names the editor, so it opens where it was made.
 *
 * **What is kept** is a hash of the secret, as for an API token (`users.ts`):
 * the store alone can't be turned back into a working link.
 *
 * **A link stops working** when it is used, when its time is up, when it is
 * cancelled, when another is made for the same email, and, for a reset, when
 * the password it was to replace has changed since (`passwordMark`).
 *
 * This module knows links. What one does to an account is the editor's
 * (the recipe editor's `controller/account/accountLinks.ts`).
 */
export type AccountLinkKind = "invite" | "reset";

const DAY = 24 * 60 * 60;

/** An invite waits for someone to get round to it; a reset is wanted now. */
export const LINK_SECONDS: Record<AccountLinkKind, number> = {
  invite: 7 * DAY,
  reset: DAY,
};

/** A link as the People page may show it: nothing that would open it. */
export interface AccountLink {
  id: string;
  kind: AccountLinkKind;
  email: string;
  /** Who made it: an email, or "the command line". */
  madeBy: string;
  /** Epoch ms. */
  createdAt: number;
  expiresAt: number;
}

export interface StoredAccountLink extends AccountLink {
  /** `sha256(secret)`, hex. */
  hash: string;
  /** For a reset: which password it replaces (`passwordMark`). */
  replaces?: string;
}

const KEY = "account-link:";
const TOKEN = /^([0-9a-f]{16})_([A-Za-z0-9_-]{43})$/;

/** Says which password hash a reset was made for, without repeating it. */
export function passwordMark(passwordHash: string | undefined): string {
  return createHash("sha256")
    .update(passwordHash ?? "")
    .digest("hex");
}

function parse(value: unknown): StoredAccountLink | null {
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value) as StoredAccountLink;
  } catch {
    return null;
  }
}

function view({
  id,
  kind,
  email,
  madeBy,
  createdAt,
  expiresAt,
}: StoredAccountLink): AccountLink {
  return { id, kind, email, madeBy, createdAt, expiresAt };
}

/** The links still waiting on this editor, the soonest to run out first. */
export async function listAccountLinks(
  storage: AuthStorage,
): Promise<AccountLink[]> {
  return (await storage.valuesUnder(KEY))
    .map(parse)
    .filter((link): link is StoredAccountLink => link !== null)
    .map(view)
    .sort((a, b) => a.expiresAt - b.expiresAt);
}

/**
 * Make a link. Answers its token, the only time it is ever whole, and what
 * the page may show. Any other link for that email stops working.
 */
export async function makeAccountLink(
  storage: AuthStorage,
  {
    kind,
    email,
    madeBy,
    replaces,
  }: Pick<StoredAccountLink, "kind" | "email" | "madeBy" | "replaces">,
  now: number = Date.now(),
): Promise<{ token: string; link: AccountLink }> {
  const id = randomBytes(8).toString("hex");
  const secret = randomBytes(32).toString("base64url");
  const stored: StoredAccountLink = {
    id,
    kind,
    email,
    madeBy,
    createdAt: now,
    expiresAt: now + LINK_SECONDS[kind] * 1000,
    hash: hashSecret(secret),
    ...(replaces ? { replaces } : {}),
  };
  for (const other of await listAccountLinks(storage)) {
    if (other.email.toLowerCase() === email.toLowerCase()) {
      await storage.delete(KEY + other.id);
    }
  }
  await storage.set(KEY + id, JSON.stringify(stored), LINK_SECONDS[kind]);
  return { token: `${id}_${secret}`, link: view(stored) };
}

/** The link a token opens, or `null` for every reason it might not. */
export async function readAccountLink(
  storage: AuthStorage,
  token: unknown,
): Promise<StoredAccountLink | null> {
  const match = typeof token === "string" ? TOKEN.exec(token.trim()) : null;
  if (!match) return null;
  const link = parse(await storage.get(KEY + match[1]));
  return link && digestsMatch(link.hash, hashSecret(match[2])) ? link : null;
}

/**
 * Take the link out of the store: `true` for one caller only, however many
 * ask at once, in this process or another.
 */
export async function takeAccountLink(
  storage: AuthStorage,
  id: string,
): Promise<boolean> {
  return (await storage.getAndDelete(KEY + id)) != null;
}

/** Put back a link whose change could not be saved, for the time it had left. */
export async function returnAccountLink(
  storage: AuthStorage,
  link: StoredAccountLink,
  now: number = Date.now(),
): Promise<void> {
  const seconds = Math.floor((link.expiresAt - now) / 1000);
  if (seconds > 0) {
    await storage.set(KEY + link.id, JSON.stringify(link), seconds);
  }
}

/** `false` when it had already gone. */
export async function cancelAccountLink(
  storage: AuthStorage,
  id: unknown,
): Promise<boolean> {
  if (typeof id !== "string" || !/^[0-9a-f]{16}$/.test(id)) return false;
  return takeAccountLink(storage, id);
}
