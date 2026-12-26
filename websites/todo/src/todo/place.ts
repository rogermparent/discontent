import path from "node:path";
import type { TodoPlace } from "@discontent/todo-collection/controller/copy";

/**
 * Whose copy of the lists this is, and where it is: one running app is one
 * person's copy. Read when asked, so one build can be run as two people.
 */
export function owner(): string {
  return process.env.TODO_NAME?.trim() || "Me";
}

export function place(): TodoPlace {
  const name = owner();
  const mailbox = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return {
    contentDirectory: path.resolve(process.env.CONTENT_DIRECTORY || "content"),
    author: { name, email: `${mailbox}@todo.invalid` },
  };
}
