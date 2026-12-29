/**
 * Make an account link from the command line: the way back in when nobody is
 * signed in to make one on the People page, and a way to make the first
 * account without typing its password here.
 *
 *     pnpm account-link invite someone@example.com --address http://my-pc:3000
 *     pnpm account-link reset someone@example.com
 *
 * Run it on the machine the editor runs on, with the editor's own
 * CONTENT_DIRECTORY and SETTINGS_DIRECTORY: a link is kept in the settings
 * folder and works only on the editor that reads it.
 */
import { resolve } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import {
  closeAuthStorages,
  lmdbSecondaryStorage,
} from "@discontent/auth/storage";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { getSettingsDirectory } from "@discontent/cms/settings";
import { makeLink } from "../controller/account/accountLinks";

const USAGE = `
Usage: pnpm account-link invite|reset <email> [--address <url>]

  invite   a link that makes an account for this email (works for 7 days)
  reset    a link that sets a new password for it (works for 24 hours)

  --address <url>   where they open the editor, like http://my-pc:3000

An account can do everything in the editor. The link works once, and only on
the editor whose SETTINGS_DIRECTORY (or ./settings) this is.
`;

/** `http://my-pc:3000` from whatever page of the editor was pasted. */
function originOf(address: string): string {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new Error("--address must be a web address, like http://my-pc:3000");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("--address must start with http:// or https://");
  }
  return url.origin;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      address: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [kind, email] = positionals;
  if (values.help || (kind !== "invite" && kind !== "reset") || !email) {
    console.log(USAGE);
    if (!values.help) process.exitCode = 1;
    return;
  }
  const origin = originOf(values.address ?? "http://localhost:3000");
  const settings = getSettingsDirectory();
  const { path, link } = await makeLink(
    getContentDirectory(),
    lmdbSecondaryStorage(resolve(settings, "auth")),
    { kind, email, madeBy: "the command line" },
  );
  console.log(`\n${origin}${path}\n`);
  console.log(
    `For ${link.email}. Works once, until ${new Date(link.expiresAt).toLocaleString()}.`,
  );
  if (!values.address) {
    console.log(
      "That address only opens on this machine. Pass --address with the one they use.",
    );
  }
  console.log(`Kept in ${settings}: it works on the editor that uses that.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closeAuthStorages());
