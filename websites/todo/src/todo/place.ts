import { headers } from "next/headers";
import { redirect } from "next/navigation";
import path from "node:path";
import { loginPath } from "@discontent/auth/redirect";
import type { TodoPlace } from "@discontent/todo-collection/controller/copy";
import { auth, usersFolder } from "../auth";

/** "roger@example.com" is Roger, unless `TODO_NAME` says who it is. */
function nameOf(email?: string): string {
  const name = process.env.TODO_NAME?.trim();
  if (name || !email) return name || "Me";
  const [first] = email.split(/[@.+]/);
  return first.charAt(0).toUpperCase() + first.slice(1);
}

/** The copy of the lists that this app is. */
export const listsFolder = () =>
  path.resolve(
    /*turbopackIgnore: true*/ process.env.CONTENT_DIRECTORY || "content",
  );

function placeOf(name: string): TodoPlace {
  const mailbox = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return {
    contentDirectory: listsFolder(),
    author: { name, email: `${mailbox}@todo.invalid` },
  };
}

/** The address bar says this computer itself, and not its name on a network. */
export function onThisComputer(host: string | null): boolean {
  return /^(localhost|127(\.\d{1,3}){3}|\[::1\])(:\d+)?$/i.test(host ?? "");
}

/**
 * Whose lists, and where, for whoever is asking; null for someone who may not.
 * One running app is one copy of the lists. With nobody set up to sign in, it
 * is open to the computer it runs on and to nobody else, whatever stands in
 * front of it.
 */
export async function visitorPlace(): Promise<TodoPlace | null> {
  if (usersFolder()) {
    const session = await auth();
    return session && placeOf(nameOf(session.user.email));
  }
  const asked = await headers();
  return onThisComputer(asked.get("host")) ? placeOf(nameOf()) : null;
}

/** For a page: the place, or off to sign in and back. */
export async function pagePlace(address: string): Promise<TodoPlace> {
  return (await visitorPlace()) ?? redirect(loginPath(address));
}
