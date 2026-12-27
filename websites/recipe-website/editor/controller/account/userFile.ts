/**
 * A change to a user file, committed (48d Dd6): the API tokens' (`tokens.ts`),
 * since 71h the password's (`password.ts`), and a new account's
 * (`accounts.ts`). Plain Node, no Next.
 */
import { readFile, rm } from "node:fs/promises";
import { relative } from "node:path";
import { contentGit } from "@discontent/cms/git/client";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import {
  commitContentChanges,
  directoryIsGitRepo,
} from "@discontent/cms/git/commit";
import { userFilePath } from "../../src/users";

/** Whether git would ignore the user file (then it is not committed). */
async function ignored(contentDirectory: string, path: string) {
  /*
   * `check-ignore` prints the path when it is ignored and nothing when it is
   * not; its exit status is no use here, since simple-git resolves a quiet
   * exit 1 (27 T3).
   */
  const out = await contentGit({ baseDir: contentDirectory }).raw([
    "check-ignore",
    "--",
    path,
  ]);
  return String(out).trim().length > 0;
}

async function commitUserFile(
  contentDirectory: string,
  email: string,
  message: string,
) {
  if (!(await directoryIsGitRepo(contentDirectory))) return;
  const path = relative(
    contentDirectory,
    userFilePath(contentDirectory, email),
  );
  if (await ignored(contentDirectory, path)) return;
  await commitContentChanges(
    message,
    { name: email, email },
    [path],
    contentDirectory,
  );
}

/**
 * Change a user file and commit it, or neither: a commit that fails (no git
 * identity, a held `index.lock`) puts the file back as it was, or takes a new
 * one away, so no token (or password, 71h) lives on unseen and no uncommitted
 * user file stops the syncs (Dd6). Call it holding the content's write lock.
 */
export async function changeAndCommit<T>(
  contentDirectory: string,
  email: string,
  change: () => Promise<T>,
  message: (result: T) => string | null,
): Promise<T> {
  const path = userFilePath(contentDirectory, email);
  const before = await readFile(path, "utf8").catch(() => null);
  const result = await change();
  const subject = message(result);
  if (subject === null) return result;
  try {
    await commitUserFile(contentDirectory, email, subject);
  } catch (error) {
    if (before === null) await rm(path, { force: true });
    else await writeFileAtomic(path, before);
    throw error;
  }
  return result;
}
