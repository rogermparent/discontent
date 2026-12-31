import { execa } from "execa";
import { buildAtOneRevision } from "@discontent/cms/content/buildAtOneRevision";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { unstable_noStore } from "next/cache";
import { auth, redirectToLogin } from "@/auth";
import { Readable } from "stream";
import {
  exportUnavailableReason,
  getExportDirectory,
} from "@/app/(editor)/(settings)/export/availability";
import { testBuildRefusal } from "@/app/(editor)/(settings)/export/testBuild";

/**
 * The one build or deploy running in this process. On `globalThis`, so the
 * Export page's Build (`exportAction.ts`) and Deploy (`deployAction`) see the
 * same one even if Next loads this module once per action bundle.
 */
const RUNNING = Symbol.for("discontent.export.currentStream");
const running = globalThis as unknown as Record<
  symbol,
  ReadableStream | undefined
>;

export type StreamActionResult = string | ReadableStream<Uint8Array>;

export interface BuildRun {
  /** A content file no page of the build reads. */
  ignore: (path: string) => boolean;
  /** Told the commit it built, once it is done; `null` without a history. */
  onBuilt: (head: string | null) => Promise<void>;
}

/**
 * Run `pnpm run <command>` in the export package and stream its output. With
 * `build`, it is a build of one state of the content, made again if something
 * was saved meanwhile (`buildAtOneRevision`). Not a server action itself (39d
 * review): a `"use server"` export would take those functions from a client;
 * only server code calls this — `deployAction` without one, `buildExport`
 * with.
 */
export async function runCommand(
  command: string,
  extraEnv?: Record<string, string>,
  build?: BuildRun,
): Promise<StreamActionResult> {
  unstable_noStore();
  const user = await auth();
  if (!user) {
    return redirectToLogin("/export");
  }
  if (running[RUNNING]) {
    return "A build is already currently running!";
  }
  const unavailable = await exportUnavailableReason();
  if (unavailable) {
    return unavailable;
  }
  const contentDirectory = getContentDirectory();
  const cwd = getExportDirectory();
  const refused = command === "deploy" ? testBuildRefusal(cwd) : undefined;
  if (refused) return refused;
  const start = () =>
    execa({
      cwd: cwd,
      all: true,
      env: {
        NODE_ENV: "production",
        CONTENT_DIRECTORY: contentDirectory,
        ...extraEnv,
      },
    })`pnpm run ${command}`;
  let output: Readable;
  let finished: Promise<unknown>;
  if (build) {
    const run = buildAtOneRevision({
      contentDirectory,
      build: start,
      ignore: build.ignore,
    });
    output = run.output;
    finished = run.finished.then(build.onBuilt);
  } else {
    const run = start();
    output = run.all;
    finished = run;
  }
  const webStream = Readable.toWeb(output) as ReadableStream;
  running[RUNNING] = webStream;
  /* Both sides handled (39d, Td3): a failed build is no unhandled rejection. */
  finished
    .catch(() => undefined)
    .finally(() => {
      running[RUNNING] = undefined;
    });

  return webStream;
}
