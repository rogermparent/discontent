"use server";

import { runCommand, type StreamActionResult } from "./runCommand";

/*
 * No `export type { StreamActionResult }` here (40c): Next's "use server"
 * transform registered the re-export as an action, and every server action
 * on /export failed with "StreamActionResult is not defined". Import the
 * type from `./runCommand`.
 */

/**
 * The Export page's Deploy: `pnpm run deploy` in the export package, its
 * output streamed. The work is `runCommand`'s. This action takes nothing from
 * its caller — a server action is a public POST, and a command or an
 * environment named in one would be run on this machine.
 */
export async function deployAction(): Promise<StreamActionResult> {
  return runCommand("deploy");
}
