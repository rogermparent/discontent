/**
 * What an account link does (`@discontent/auth/links` keeps them): an invite
 * makes an account, a reset replaces a forgotten password.
 *
 * - **Making one** is for someone signed in, who types their own password
 *   again (`actions/accountLinks.ts`): otherwise a browser left signed in
 *   could reset its owner's password, which Change password refuses.
 * - **Using one** needs no sign-in. The link is taken out of the store under
 *   the content's write lock, before the account is touched, so it works once
 *   however many try; when the save then fails it is put back.
 * - **A reset ends every sign-in** of that account: on this editor at once,
 *   on the other when the file reaches it (`signedOutBefore`). API tokens stay
 *   unless the person asks for them to go too.
 *
 * No token, password or hash is ever logged, answered or put in an error.
 * Plain Node, no Next: `scripts/account-link.ts` makes links too.
 */
import {
  makeAccountLink,
  passwordMark,
  readAccountLink,
  returnAccountLink,
  takeAccountLink,
  type AccountLink,
  type AccountLinkKind,
  type StoredAccountLink,
} from "@discontent/auth/links";
import { hashPassword, roundsFor } from "@discontent/auth/password";
import type { AuthStorage } from "@discontent/auth/storage";
import type { StoredUser } from "@discontent/auth/userFiles";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import { assertNoMergeInProgress } from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { readUser, userFilePath } from "../../src/users";
import { passwordProblems } from "../../src/users/passwordRules";
import {
  AccountError,
  NEW_ACCOUNT_ROUNDS,
  accountEmail,
  createAccount,
  findAccount,
} from "./accounts";
import { changeAndCommit } from "./userFile";

/** The page a link opens. The token follows it after a `#` (`linkPath`). */
export const ACCOUNT_LINK_PATH = "/account-link";

/**
 * The token goes after a `#`, which a browser keeps to itself: it is in no
 * request, so in no server's or proxy's log, no `Referer`, and nothing a chat
 * app fetches to preview the link.
 */
export function linkPath(token: string): string {
  return `${ACCOUNT_LINK_PATH}#${token}`;
}

/** Make an invite, or a reset for an account that is there. */
export async function makeLink(
  contentDirectory: string,
  storage: AuthStorage,
  input: { kind: AccountLinkKind; email: unknown; madeBy: string },
): Promise<{ path: string; link: AccountLink }> {
  const { kind, madeBy } = input;
  let email = accountEmail(input.email);
  const account = await findAccount(contentDirectory, email);
  if (kind === "invite" && account) {
    throw new AccountError(
      `${email} already has an account. Make a reset link if they forgot the password.`,
    );
  }
  if (kind === "reset") {
    if (!account) throw new AccountError(`${email} has no account here.`);
    email = account.email;
  }
  const { token, link } = await makeAccountLink(storage, {
    kind,
    email,
    madeBy,
    ...(account ? { replaces: passwordMark(account.password) } : {}),
  });
  return { path: linkPath(token), link };
}

/** Whether the account is still as the link needs it. */
function stands(
  link: StoredAccountLink,
  account: StoredUser | undefined,
): boolean {
  if (link.kind === "invite") return !account;
  return !!account && passwordMark(account.password) === link.replaces;
}

/** What the page says a link is for. Only ever told to whoever holds it. */
export interface OpenLink {
  kind: AccountLinkKind;
  email: string;
  expiresAt: number;
  /** A reset's: how many API tokens the account has. */
  tokens: number;
}

/** The link a token opens, or `null`, with no word on why. */
export async function openLink(
  contentDirectory: string,
  storage: AuthStorage,
  token: unknown,
): Promise<OpenLink | null> {
  const link = await readAccountLink(storage, token);
  if (!link) return null;
  const account = await findAccount(contentDirectory, link.email);
  if (!stands(link, account)) return null;
  const { kind, email, expiresAt } = link;
  const record = account && (await readUser(contentDirectory, account.id));
  return { kind, email, expiresAt, tokens: record?.tokens?.length ?? 0 };
}

export type NewPasswordField = "next" | "repeat";

/** Something typed that can't be used, and which field it is about. */
export class NewPasswordError extends Error {
  constructor(
    message: string,
    readonly field: NewPasswordField,
  ) {
    super(message);
  }
}

export function readNewPassword(next: unknown, repeat: unknown): string {
  if (typeof next !== "string" || !next) {
    throw new NewPasswordError("Enter a password.", "next");
  }
  const problems = passwordProblems(next);
  if (problems.length > 0) {
    throw new NewPasswordError(`${problems.join(". ")}.`, "next");
  }
  if (repeat !== next) {
    throw new NewPasswordError("The two passwords differ.", "repeat");
  }
  return next;
}

/**
 * Use a link. Answers whose account it was, or `null` when the link doesn't
 * work (any more), with nothing changed. The slow part (bcrypt) runs before
 * the lock, and only for a token that opens something.
 */
export async function redeemLink(
  contentDirectory: string,
  storage: AuthStorage,
  token: unknown,
  { password, dropTokens }: { password: string; dropTokens?: boolean },
): Promise<{ kind: AccountLinkKind; email: string; userId: string } | null> {
  const link = await readAccountLink(storage, token);
  if (!link) return null;
  const seen = await findAccount(contentDirectory, link.email);
  if (!stands(link, seen)) return null;
  const passwordHash = await hashPassword(
    password,
    seen?.password ? roundsFor(seen.password) : NEW_ACCOUNT_ROUNDS,
  );
  return withWriteLock(contentDirectory, "use an account link", async () => {
    await assertNoMergeInProgress(contentDirectory);
    const account = await findAccount(contentDirectory, link.email);
    if (!stands(link, account)) return null;
    if (!(await takeAccountLink(storage, link.id))) return null;
    try {
      if (account) {
        await resetPassword(contentDirectory, account, {
          passwordHash,
          dropTokens,
        });
      } else {
        await createAccount(contentDirectory, {
          email: link.email,
          passwordHash,
        });
      }
    } catch (error) {
      await returnAccountLink(storage, link);
      throw error;
    }
    const userId = account?.id ?? link.email;
    return { kind: link.kind, email: link.email, userId };
  });
}

/** Under the write lock. */
async function resetPassword(
  contentDirectory: string,
  { id }: StoredUser,
  { passwordHash, dropTokens }: { passwordHash: string; dropTokens?: boolean },
): Promise<void> {
  const stored = await readUser(contentDirectory, id);
  if (!stored) throw new Error("The account's file went away.");
  const { tokens, ...user } = stored;
  const record = {
    ...user,
    password: passwordHash,
    signedOutBefore: new Date().toISOString(),
    ...(tokens && !dropTokens ? { tokens } : {}),
  };
  await changeAndCommit(
    contentDirectory,
    id,
    /* Whole or not at all: a sign-in may be reading the file. */
    () =>
      writeFileAtomic(
        userFilePath(contentDirectory, id),
        `${JSON.stringify(record, null, 2)}\n`,
      ),
    () => "Reset a password",
  );
}
