import { PassThrough, type Readable } from "node:stream";
import { finished as ended } from "node:stream/promises";
import { readHead } from "../git/indexStamp";
import { GitCommandError, runGit } from "../git/run";

/** A build under way: its output, and when it is over. `execa`'s shape. */
export interface RunningBuild extends PromiseLike<unknown> {
  all?: Readable;
}

export interface OneRevisionOptions {
  contentDirectory: string;
  /** Start a build of the content as it is now. */
  build: () => RunningBuild;
  /** A file, relative to the content directory, that no built page reads. */
  ignore?: (path: string) => boolean;
  /** Builds to start before giving up. */
  tries?: number;
}

export interface OneRevisionBuild {
  /** The output of every build it took, one after the other. */
  output: Readable;
  /**
   * The commit the build is of, or `null` where there is no history to tell
   * by. Rejects if a build fails, or if none was left alone.
   */
  finished: Promise<string | null>;
}

const AGAIN =
  "\nSomething was saved while this was building, so it's building again.\n\n";
const GIVE_UP =
  "\nSomething was saved during every try, so some pages may be older than others. Build again once you've stopped editing.\n";

/**
 * Build a site from one state of its content.
 *
 * A static build reads the content for minutes, page by page, while the editor
 * goes on saving. A save that lands in between is on the pages built after it
 * and not on the ones before: a list without the item, or a link to a page
 * that isn't there. So the commit is noted before a build and compared after
 * it, and a build that was saved into is made again.
 *
 * It looks at commits, which every save through the engine makes. It can't see
 * a file changed by hand and not committed.
 */
export function buildAtOneRevision({
  contentDirectory,
  build,
  ignore = () => false,
  tries = 3,
}: OneRevisionOptions): OneRevisionBuild {
  const output = new PassThrough();
  const run = async () => {
    for (let left = tries; ; left--) {
      const head = await readHead(contentDirectory);
      const running = build();
      const told = running.all && ended(running.all).catch(() => undefined);
      running.all?.pipe(output, { end: false });
      try {
        await running;
      } finally {
        await told;
      }
      if (!(await savedSince(contentDirectory, head, ignore))) return head;
      output.write(left > 1 ? AGAIN : GIVE_UP);
      if (left <= 1) throw new Error("The content changed during every build.");
    }
  };
  const finished = run().finally(() => output.end());
  /* Whoever only reads the output has been told there. */
  finished.catch(() => undefined);
  return { output, finished };
}

/** Whether anything a page reads was committed since `head`. */
async function savedSince(
  contentDirectory: string,
  head: string | null,
  ignore: (path: string) => boolean,
): Promise<boolean> {
  const now = await readHead(contentDirectory);
  if (now === head) return false;
  if (!now || !head) return true;
  try {
    const changed = await runGit(contentDirectory, [
      "diff-tree",
      "-r",
      "--name-only",
      "--no-renames",
      "-z",
      head,
      now,
    ]);
    return changed.split("\0").some((path) => path !== "" && !ignore(path));
  } catch (error) {
    if (error instanceof GitCommandError) return true;
    throw error;
  }
}
