import path from "node:path";
import { createEditorAuth, type EditorAuth } from "@discontent/auth/config";
import { createNextAuthHelpers } from "@discontent/auth/next";
import { readStoredUser, sessionStands } from "@discontent/auth/userFiles";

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

/** What this app keeps for itself, beside the lists and never in them. */
export const settingsFolder = (name: string) =>
  path.resolve(
    /*turbopackIgnore: true*/ process.env.TODO_SETTINGS || "settings",
    name,
  );

let made: EditorAuth | undefined;
/* On first use: a build imports this and has no settings to open. */
const getAuth = () =>
  (made ??= createEditorAuth({
    appName: "Todo",
    cookiePrefix: COOKIE_PREFIX,
    usersDirectory: () => usersFolder()!,
    storageDirectory: settingsFolder("auth"),
  }));

export const { auth, signInWithPassword, signOut } = createNextAuthHelpers({
  getAuth,
  usersDirectory: () => usersFolder()!,
  cookiePrefix: COOKIE_PREFIX,
});

/** Whether a sign-in still stands: not signed out, over, or the person gone. */
export async function stillSignedIn({
  user,
  session,
}: {
  user: string;
  session: string;
}): Promise<boolean> {
  const folder = usersFolder();
  const stored = folder && (await readStoredUser(folder, user));
  if (!stored) return false;
  return (await getAuth().storage.listUserSessions(user)).some(
    ({ id, createdAt }) => id === session && sessionStands(stored, createdAt),
  );
}
