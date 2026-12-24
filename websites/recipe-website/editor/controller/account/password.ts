/**
 * Change password (71h, left out of 48d's Account & devices).
 *
 * The password is the bcrypt hash in the owner's user file, in the content
 * repository (47e), so a change is a change to the content: written and
 * committed under the repository's write lock, as an API token's is (48d Dd6),
 * and carried to the other editor by the next sync. Everything else in the
 * file, its tokens above all, is kept as it was.
 *
 * Neither password is ever logged, answered or put in an error. Plain Node,
 * no Next: the action (`controller/actions/account.ts`) holds the session,
 * the limit on tries and the sign-out of the other devices.
 */
import {
  hashPassword,
  roundsFor,
  verifyPassword,
} from "@discontent/auth/password";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import { assertNoMergeInProgress } from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { readUser, userFilePath } from "../../src/users";
import { passwordProblems } from "../../src/users/passwordRules";
import { changeAndCommit } from "./userFile";

export type PasswordField = "current" | "next" | "repeat";

/** Something typed that can't be used, and which field it is about. */
export class PasswordInputError extends Error {
  constructor(
    message: string,
    readonly field: PasswordField,
  ) {
    super(message);
  }
}

export interface PasswordChange {
  current: string;
  next: string;
}

/**
 * The form's three fields, checked before anything is read or counted as a
 * try: all there, the new one twice alike, by the rules, and new.
 */
export function readPasswordChange(input: {
  current: unknown;
  next: unknown;
  repeat: unknown;
}): PasswordChange {
  const { current, next, repeat } = input;
  if (typeof current !== "string" || !current) {
    throw new PasswordInputError("Enter your current password.", "current");
  }
  if (typeof next !== "string" || !next) {
    throw new PasswordInputError("Enter a new password.", "next");
  }
  const problems = passwordProblems(next);
  if (problems.length > 0) {
    throw new PasswordInputError(`${problems.join(". ")}.`, "next");
  }
  if (next === current) {
    throw new PasswordInputError(
      "That is the password you typed as your current one. Choose a new one.",
      "next",
    );
  }
  if (repeat !== next) {
    throw new PasswordInputError("The two new passwords differ.", "repeat");
  }
  return { current, next };
}

/**
 * Store the owner's new password and commit it. `false`, with nothing
 * written, when `current` isn't their password. The slow part (bcrypt, twice)
 * runs before the lock, so nobody else's save waits on it; the file is read
 * again inside it, and a password changed meanwhile stands.
 */
export async function changePassword(
  contentDirectory: string,
  email: string,
  { current, next }: PasswordChange,
): Promise<boolean> {
  const seen = (await readUser(contentDirectory, email))?.password;
  if (!seen || !(await verifyPassword({ hash: seen, password: current }))) {
    return false;
  }
  const password = await hashPassword(next, roundsFor(seen));
  return withWriteLock(contentDirectory, "change the password", async () => {
    /* Refused before the file is touched, as a token's change is. */
    await assertNoMergeInProgress(contentDirectory);
    const user = await readUser(contentDirectory, email);
    if (user?.password !== seen) return false;
    await changeAndCommit(
      contentDirectory,
      email,
      /* Whole or not at all: a sign-in may be reading the file. */
      () =>
        writeFileAtomic(
          userFilePath(contentDirectory, email),
          `${JSON.stringify({ ...user, password }, null, 2)}\n`,
        ),
      () => "Change password",
    );
    return true;
  });
}
