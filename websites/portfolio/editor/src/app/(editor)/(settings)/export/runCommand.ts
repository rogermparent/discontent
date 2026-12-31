import { execa } from "execa";
import { buildAtOneRevision } from "@discontent/cms/content/buildAtOneRevision";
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
 * environment from whoever sent it. Only server code (`buildExport` and
 * `deployExport`) calls it.
 *
 * A build is of one state of the content: if something is saved while it runs,
 * it runs again (`buildAtOneRevision`).
 */
export async function runCommand(
  command: "build" | "deploy",
  extraEnv?: Record<string, string>,
): Promise<StreamActionResult> {
  unstable_noStore();
  const user = await auth();
  if (!user) {
    return redirectToLogin("/export");
  }
  if (currentStream) {
    return "A build or a deploy is already running.";
  }
  /* A test server never publishes, whatever the machine is signed in to. */
  if (command === "deploy" && process.env.TEST_MODE) {
    return "Not deployed: this editor is running in test mode.";
  }
  const contentDirectory = getContentDirectory();
  const cwd = resolve("..", "export");
  const start = () =>
    execa({
      cwd,
      all: true,
      env: {
        NODE_ENV: "production",
        CONTENT_DIRECTORY: contentDirectory,
        /* This server's own, which `next build --webpack` refuses to run beside. */
        TURBOPACK: undefined,
        ...extraEnv,
      },
    })`pnpm run ${command}`;
  let output: Readable;
  let finished: Promise<unknown>;
  if (command === "build") {
    ({ output, finished } = buildAtOneRevision({
      contentDirectory,
      build: start,
    }));
  } else {
    const run = start();
    output = run.all;
    finished = run;
  }
  const webStream = Readable.toWeb(output);
  currentStream = webStream as ReadableStream;
  /* A refused deploy or a failed build says so in the log, not as an
     unhandled rejection. */
  finished
    .catch(() => undefined)
    .finally(() => {
      currentStream = undefined;
    });

  return currentStream;
}
