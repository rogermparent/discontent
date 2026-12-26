import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The guests' menu's script, as it is written (`menu.js`, beside this file).
 * Read, not imported: a bundler would make it part of the app. Both apps run
 * from their own folder, with `common/` beside it.
 */
export function readGuestMenuScript(
  app: string = /*turbopackIgnore: true*/ process.cwd(),
): Promise<string> {
  return readFile(
    /*turbopackIgnore: true*/ path.join(
      app,
      "../common/components/GuestMenu/menu.js",
    ),
    "utf8",
  );
}
