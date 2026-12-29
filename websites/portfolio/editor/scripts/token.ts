/**
 * API tokens for the portfolio editor: what a client on another machine sends
 * to `/api/mcp`.
 *
 *     pnpm token create -e you@example.com -n laptop [--read-only]
 *     pnpm token list   -e you@example.com
 *     pnpm token revoke -e you@example.com --id 1a2b3c4d
 *
 * A token is shown once; only its hash is kept, in that user's file. Revoking
 * one takes effect on the next request.
 */
import { parseArgs } from "node:util";
import {
  addTokenToUser,
  readUser,
  removeTokensFromUser,
  scopeOf,
} from "@discontent/auth/users";
import { portfolioTarget } from "../cli/target";

const USAGE = `Usage: pnpm token <create|list|revoke> -e <email> [options]

  create  -n, --name <name>  what it is for, e.g. "laptop"
              --read-only    it can read and never write
  list
  revoke      --id <id>      the 8 characters after pfl_, or as list shows

  --content-dir <dir>        the content folder; else the editor's own`;

export async function run(argv: string[]): Promise<string> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      email: { type: "string", short: "e" },
      name: { type: "string", short: "n" },
      id: { type: "string" },
      "read-only": { type: "boolean" },
      "content-dir": { type: "string" },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: true,
  });
  const [command] = positionals;
  const { email, name, id } = values;
  if (values.help || !command) return USAGE;
  if (!email) throw new Error(`Say whose token it is with -e.\n\n${USAGE}`);
  const { contentDirectory } = portfolioTarget({
    contentDir: values["content-dir"],
  });

  switch (command) {
    case "create": {
      if (!name) throw new Error(`Name the token with -n.\n\n${USAGE}`);
      const scope = values["read-only"] ? "read" : "write";
      const token = await addTokenToUser(contentDirectory, email, name, {
        scope,
        prefix: "pfl",
      });
      return `${token}

This is the only time it is shown. It can ${scope === "read" ? "read" : "read and write"} the portfolio.
Send it over HTTPS, or to this machine only: plain HTTP shows it to the network.`;
    }
    case "list": {
      const user = await readUser(contentDirectory, email);
      if (!user) throw new Error(`There is no user ${email}.`);
      const tokens = user.tokens ?? [];
      return tokens.length === 0
        ? "No tokens."
        : tokens
            .map((token) =>
              [
                token.id,
                scopeOf(token).padEnd(5),
                token.createdAt.slice(0, 10),
                token.name,
              ].join("  "),
            )
            .join("\n");
    }
    case "revoke": {
      if (!id) throw new Error(`Say which with --id.\n\n${USAGE}`);
      const [gone] = await removeTokensFromUser(contentDirectory, email, {
        id,
      });
      if (!gone) throw new Error(`${email} has no token ${id}.`);
      return `Revoked ${gone.id} (${gone.name}).`;
    }
    default:
      throw new Error(USAGE);
  }
}

if (require.main === module) {
  run(process.argv.slice(2)).then(console.log, (error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
