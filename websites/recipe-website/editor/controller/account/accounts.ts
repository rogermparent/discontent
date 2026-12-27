/**
 * Who has an account, and making one. An account is a file in the content
 * repository (`src/users`), so a new one is written and committed under the
 * repository's write lock, as every change to one is (48d Dd6), and the next
 * sync carries it to the other editor. Left uncommitted, as `create-user`
 * left it until it came through here, it stops every sync (`dirty_tree`).
 *
 * There are no roles: an account can do everything here.
 *
 * Plain Node, no Next: `scripts/create-user.ts` calls it too.
 */
import { listStoredUsers, type StoredUser } from "@discontent/auth/userFiles";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import { assertNoMergeInProgress } from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { userFilePath, usersDirectory, type UserRecord } from "../../src/users";
import { changeAndCommit } from "./userFile";

/** What a new password is hashed at, for an account made here. */
export const NEW_ACCOUNT_ROUNDS = 12;

/** Something about an account that can't be done, in words for the person. */
export class AccountError extends Error {}

const EMAIL = /^[^\s@/\\]+@[^\s@/\\]+\.[^\s@/\\]+$/;

/**
 * An email as an account has it: trimmed and lower-cased. It is also the
 * file's name, so nothing that is a path, a dotfile or too long for one.
 */
export function accountEmail(raw: unknown): string {
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!email) throw new AccountError("Enter an email address.");
  if (
    !EMAIL.test(email) ||
    email.startsWith(".") ||
    /[\u0000-\u001f\u007f]/.test(email) ||
    Buffer.byteLength(email) > 200
  ) {
    throw new AccountError("That doesn't look like an email address.");
  }
  return email;
}

/** The account with this email, whatever case its file is in. */
export async function findAccount(
  contentDirectory: string,
  email: string,
): Promise<StoredUser | undefined> {
  const wanted = email.trim().toLowerCase();
  return (await listAccounts(contentDirectory)).find(
    (user) => user.email.toLowerCase() === wanted,
  );
}

/** Every account, by email. For the server alone: it holds password hashes. */
export function listAccounts(contentDirectory: string): Promise<StoredUser[]> {
  return listStoredUsers(usersDirectory(contentDirectory));
}

/** Write and commit a new account. Refused when the email has one. */
export async function createAccount(
  contentDirectory: string,
  { email: raw, passwordHash }: { email: string; passwordHash: string },
): Promise<string> {
  const email = accountEmail(raw);
  const record: UserRecord = {
    email,
    password: passwordHash,
    createdAt: new Date().toISOString(),
  };
  const path = userFilePath(contentDirectory, email);
  await withWriteLock(contentDirectory, "add an account", async () => {
    /* Refused before the file is touched, as a token's change is. */
    await assertNoMergeInProgress(contentDirectory);
    if (await findAccount(contentDirectory, email)) {
      throw new AccountError(`${email} already has an account.`);
    }
    await changeAndCommit(
      contentDirectory,
      email,
      () => writeFileAtomic(path, `${JSON.stringify(record, null, 2)}\n`),
      () => "Add an account",
    );
  });
  return path;
}
