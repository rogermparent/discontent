import { resolve } from "node:path";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { getSettingsDirectory } from "@discontent/cms/settings";
import {
  TEST_MODE_SIGN_IN_RATES,
  createEditorAuth,
  type EditorAuth,
} from "@discontent/auth/config";
import { createNextAuthHelpers } from "@discontent/auth/next";
import type { AuthStorage } from "@discontent/auth/storage";
import { readStoredUser, sessionStands } from "@discontent/auth/userFiles";
import { usersDirectory } from "./users";

/**
 * The recipe editor's sign-in (47e: Better Auth, replacing Auth.js v5 beta).
 *
 * - `auth()` — the signed-in owner (`{user: {id, email}}`) or `null`; every
 *   page and action that needs the owner checks it itself.
 * - `redirectToLogin(redirectTo)` — to `/login`, coming back to a path on
 *   this host.
 * - The sign-in, sign-out and sign-out-everywhere bodies, wrapped as server
 *   actions in `app/authActions.ts`.
 *
 * Users are the content repo's `users/<email>` files (read-only here; the API
 * tokens in them are `./users`' business). Sessions live in
 * `<settings>/auth`, outside the content repo.
 */
const COOKIE_PREFIX = "recipe-editor";

let current: { storageDirectory: string; value: EditorAuth } | undefined;

/*
 * One instance per settings directory, made on first use: nothing opens the
 * session store at import (a build imports every page), and a test that moves
 * SETTINGS_DIRECTORY gets a fresh one.
 */
function getAuth(): EditorAuth {
  const storageDirectory = resolve(
    /*turbopackIgnore: true*/ getSettingsDirectory(),
    "auth",
  );
  if (current?.storageDirectory !== storageDirectory) {
    current = {
      storageDirectory,
      value: createEditorAuth({
        appName: "Recipe Editor",
        cookiePrefix: COOKIE_PREFIX,
        usersDirectory: () => usersDirectory(getContentDirectory()),
        storageDirectory,
        /*
         * The Playwright suite signs in dozens of times a minute from one
         * address (one worker, fresh sign-ins per spec); the limits
         * themselves are covered by vitest.
         */
        ...(process.env.TEST_MODE ? TEST_MODE_SIGN_IN_RATES : {}),
      }),
    };
  }
  return current.value;
}

export const {
  auth,
  redirectToLogin,
  listOwnSessions,
  signOutSession,
  signOutOtherSessions,
  currentPasswordRefusal,
  currentPasswordAccepted,
  signInWithPassword,
  startSignIn,
  signOut,
  signOutEverywhere,
} = createNextAuthHelpers({
  getAuth,
  usersDirectory: () => usersDirectory(getContentDirectory()),
  cookiePrefix: COOKIE_PREFIX,
});

/**
 * 69n: the ids of `userId`'s live sign-ins on this editor. A device's push
 * notifications follow the sign-in that turned them on: once it has ended
 * (signed out elsewhere, expired), the device gets nothing.
 */
export async function liveSessionIds(userId: string): Promise<string[]> {
  const now = Date.now();
  const user = await readStoredUser(
    usersDirectory(getContentDirectory()),
    userId,
  );
  return (await getAuth().storage.listUserSessions(userId))
    .filter(
      (session) =>
        session.expiresAt > now &&
        (!user || sessionStands(user, session.createdAt)),
    )
    .map((session) => session.id);
}

/** The store account links are kept in, beside this editor's sessions. */
export function accountLinkStore(): AuthStorage {
  return getAuth().storage;
}

/** End every sign-in of an account on this editor: what a reset link does. */
export async function endSignIns(userId: string): Promise<void> {
  await getAuth().storage.sweepUserSessions(userId);
}
