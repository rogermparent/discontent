/**
 * The app as a phone has it: people sign in, and one copy of the lists. The
 * build is there already (`playwright.config.ts` starts this one second).
 */
import { spawn } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { hashPassword } from "@discontent/auth/password";
import {
  addTodo,
  createList,
} from "@discontent/todo-collection/controller/write";

const APP = path.resolve(__dirname, "..");
const folder = path.join(APP, "test-copies-phone");

async function main() {
  await rm(folder, { recursive: true, force: true });
  await mkdir(path.join(folder, "users"), { recursive: true });
  await writeFile(
    path.join(folder, "users", "ada@example.com"),
    JSON.stringify({
      email: "ada@example.com",
      password: await hashPassword("correct horse battery"),
    }),
  );
  const place = {
    contentDirectory: path.join(folder, "lists"),
    author: { name: "Ada", email: "ada@todo.invalid" },
  };
  await mkdir(place.contentDirectory);
  const list = await createList(place, "Farm stand");
  for (const title of ["Sweet corn", "Peaches", "Eggs"]) {
    await addTodo(place, list, title);
  }
  const app = spawn(
    path.join(APP, "node_modules/.bin/next"),
    ["start", "-H", "127.0.0.1", "--port", process.argv[2]],
    {
      cwd: APP,
      stdio: "inherit",
      env: {
        ...process.env,
        AUTH_SECRET: "only-for-the-tests-0123456789abcdef",
        CONTENT_DIRECTORY: place.contentDirectory,
        TODO_USERS: path.join(folder, "users"),
        TODO_SETTINGS: path.join(folder, "settings"),
      },
    },
  );
  process.on("SIGTERM", () => app.kill()).on("SIGINT", () => app.kill());
}

void main();
