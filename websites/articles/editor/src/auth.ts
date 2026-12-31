import { join } from "node:path";
import {
  createEditorAuth,
  TEST_MODE_SIGN_IN_RATES,
  type EditorAuth,
} from "@discontent/auth/config";
import { createNextAuthHelpers } from "@discontent/auth/next";
import { getSettingsDirectory } from "@discontent/cms/settings";
import { privateFolder } from "../controller/privateFolder";

/**
 * The editors' shared sign-in. Who may is a file each in the private folder's
 * `users`, never in the articles' folder, whose history may be pushed.
 */
const COOKIE_PREFIX = "articles-editor";

const usersDirectory = () =>
  join(/*turbopackIgnore: true*/ getSettingsDirectory(), "users");

let made: EditorAuth | undefined;
/* On first use: a build imports this and has no private folder to open. */
const getAuth = () =>
  (made ??= createEditorAuth({
    appName: "Articles",
    cookiePrefix: COOKIE_PREFIX,
    usersDirectory,
    storageDirectory: join(
      /*turbopackIgnore: true*/ privateFolder(),
      "sessions",
    ),
    /* The Playwright suite signs in many times a minute from one address. */
    ...(process.env.TEST_MODE ? TEST_MODE_SIGN_IN_RATES : {}),
  }));

export const { auth, redirectToLogin, signInWithPassword, signOut } =
  createNextAuthHelpers({
    getAuth,
    usersDirectory,
    cookiePrefix: COOKIE_PREFIX,
  });

/**
 * Whoever is signed in, for a page; anyone else goes to sign in and comes
 * back. Every page but `/login` starts with it: this app shows nothing, a
 * published article included, to someone who isn't.
 */
export async function signedIn(path: string): Promise<string> {
  const email = (await auth())?.user.email;
  return email ?? redirectToLogin(path);
}

/** The same for a save, which says so instead of losing what was typed. */
export async function author() {
  const email = (await auth())?.user.email;
  return email ? { name: email, email } : null;
}
