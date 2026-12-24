import { execa } from "execa";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { unstable_noStore } from "next/cache";
import { auth, redirectToLogin } from "@/auth";
import { resolve } from "path";
import { Readable } from "stream";

let currentStream: ReadableStream | undefined;

export type StreamActionResult = string | ReadableStream<Uint8Array>;

/**
 * Run one of the export app's package scripts and stream its output back.
 *
 * This replaces the deleted `(editor)/build` and `(editor)/deploy` route
 * handlers, which had no auth at all. Not a server action itself: a
 * `"use server"` export is a public POST, and would take the command and the
 * environment from whoever sent it. Only server code (`buildExport`) calls it.
 */
export async function runCommand(
  command: string,
  extraEnv?: Record<string, string>,
): Promise<StreamActionResult> {
  unstable_noStore();
  const user = await auth();
  if (!user) {
    return redirectToLogin("/export");
  }
  if (currentStream) {
    return "A build is already currently running!";
  }
  const contentDirectory = getContentDirectory();
  const cwd = resolve("..", "export");
  const newBuild = execa({
    cwd,
    all: true,
    env: {
      NODE_ENV: "production",
      CONTENT_DIRECTORY: contentDirectory,
      ...extraEnv,
    },
  })`pnpm run ${command}`;
  if (!newBuild.all) {
    throw new Error("Run has no all stream");
  }
  const webStream = Readable.toWeb(newBuild.all);
  currentStream = webStream as ReadableStream;
  newBuild.finally(() => {
    currentStream = undefined;
  });

  return currentStream;
}
