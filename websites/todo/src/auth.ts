import path from "node:path";
import { createEditorAuth, type EditorAuth } from "@discontent/auth/config";
import { createNextAuthHelpers } from "@discontent/auth/next";

/**
 * The same sign-in as the recipe editor's (`@discontent/auth`): `TODO_USERS` is
 * the folder of people who may, which can be the recipe editor's own, so one
 * email and password opens both. Who is signed in here is this app's to keep.
 */
export const usersFolder = () => {
  const folder = process.env.TODO_USERS;
  return folder ? path.resolve(/*turbopackIgnore: true*/ folder) : undefined;
};

const COOKIE_PREFIX = "todo";

let made: EditorAuth | undefined;
/* On first use: a build imports this and has no settings to open. */
const getAuth = () =>
  (made ??= createEditorAuth({
    appName: "Todo",
    cookiePrefix: COOKIE_PREFIX,
    usersDirectory: () => usersFolder()!,
    storageDirectory: path.resolve(
      /*turbopackIgnore: true*/ process.env.TODO_SETTINGS || "settings",
      "auth",
    ),
  }));

export const { auth, signInWithPassword, signOut } = createNextAuthHelpers({
  getAuth,
  usersDirectory: () => usersFolder()!,
  cookiePrefix: COOKIE_PREFIX,
});
