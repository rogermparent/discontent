/**
 * `recipes push-keys --subject <mailto:…|https://…> --env-file <file>
 * [--replace]` (69n): a VAPID key pair for push notifications, written into
 * an env file as the three variables the editor reads
 * (`controller/push/config.ts`). The private key is written to the file
 * (mode 600) and **never printed** — the output names the file, the
 * variables and the public key.
 *
 * - On the workstation: `--env-file ~/.config/recipe-deploy/workstation.env`
 *   (the editor unit's `EnvironmentFile`), then restart the editor.
 * - For the Pi: `--env-file ~/.config/recipe-deploy/uraninite.env`, then
 *   `pnpm deploy:pi`, which copies the three lines into the Pi's `.env`.
 *
 * A file that has any of the three already is left alone unless
 * `--replace`: new keys end every subscription made with the old ones (each
 * device turns notifications on again).
 */
import { randomBytes } from "node:crypto";
import {
  chmod,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { UsageError } from "../../controller/curation/errors";
import { PUSH_ENV, validSubject } from "../../controller/push/config";
import { resolveUserPath } from "../input";
import { booleanOption, stringOption, type CommandDef } from "./types";

export interface PushKeysResult {
  file: string;
  publicKey: string;
  subject: string;
  /** The variables written; the private key's value is never in a result. */
  variables: string[];
  replaced: boolean;
}

/** `~/x` as the shell would have it; else as typed, from where it was typed. */
function userPath(file: string): string {
  if (file === "~" || file.startsWith("~/")) {
    return path.join(os.homedir(), file.slice(2));
  }
  return resolveUserPath(file);
}

const NAMES = Object.values(PUSH_ENV);
const LINE = new RegExp(`^\\s*(?:export\\s+)?(${NAMES.join("|")})\\s*=`);

const COMMENT = "# Push notifications (69n): pnpm recipes push-keys";

/** The env file with the three lines (re)written, the rest kept as it was. */
export function withPushKeys(
  text: string,
  lines: Record<string, string>,
): string {
  const kept = text
    .split("\n")
    .filter((line) => !LINE.test(line) && line !== COMMENT)
    .join("\n")
    .replace(/\n*$/, "");
  const added = Object.entries(lines)
    .map(([name, value]) => `${name}=${value}`)
    .join("\n");
  return `${kept ? `${kept}\n` : ""}${COMMENT}\n${added}\n`;
}

export async function writePushKeys({
  file,
  subject,
  replace = false,
  generate,
}: {
  file: string;
  subject: string;
  replace?: boolean;
  generate?: () => { publicKey: string; privateKey: string };
}): Promise<PushKeysResult> {
  if (/[\r\n]/.test(subject)) {
    throw new UsageError("--subject must be one line.");
  }
  if (!validSubject(subject)) {
    throw new UsageError(
      `--subject must be mailto:<your address> or an https:// URL — not "${subject}".`,
    );
  }
  let text = "";
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const present = text.split("\n").some((line) => LINE.test(line));
  if (present && !replace) {
    throw new UsageError(
      `${file} already has push keys. --replace makes new ones — every device then turns notifications on again.`,
    );
  }
  /* Loaded here, not with the command table (35q's lazy startup). */
  const { publicKey, privateKey } = generate
    ? generate()
    : (await import("web-push")).generateVAPIDKeys();
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  /*
   * Written beside it at 0600 and renamed over it: the private key is never
   * in a file anyone else may read, and a crash leaves the old file whole.
   */
  const temporary = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(
      temporary,
      withPushKeys(text, {
        [PUSH_ENV.publicKey]: publicKey,
        [PUSH_ENV.privateKey]: privateKey,
        [PUSH_ENV.subject]: subject,
      }),
      { mode: 0o600, flag: "wx" },
    );
    await chmod(temporary, 0o600);
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  return {
    file,
    publicKey,
    subject,
    variables: NAMES,
    replaced: present,
  };
}

export const pushKeysCommand: CommandDef<PushKeysResult> = {
  name: "push-keys",
  usage: `recipes push-keys --subject <mailto:you@example.com|https://…> --env-file <file> [--replace]

Make a VAPID key pair for the editor's push notifications (69n) and write
${NAMES.join(", ")} into <file> (mode 600; its other lines are kept). The
private key goes only into the file: it is never printed.

  Workstation: --env-file ~/.config/recipe-deploy/workstation.env, then
               systemctl --user restart recipe-workstation
  Pi:          --env-file ~/.config/recipe-deploy/uraninite.env, then
               pnpm deploy:pi

A file with push keys already is left alone unless --replace (new keys end
every subscription: each device turns notifications on again).`,
  options: {
    subject: { type: "string" },
    "env-file": { type: "string" },
    replace: { type: "boolean" },
  },
  async run({ options }) {
    const subject = stringOption(options, "subject");
    const file = stringOption(options, "env-file");
    if (!subject) throw new UsageError("push-keys needs --subject.");
    if (!file) throw new UsageError("push-keys needs --env-file.");
    return writePushKeys({
      file: userPath(file),
      subject,
      replace: booleanOption(options, "replace"),
    });
  },
  format(result) {
    return [
      `${result.replaced ? "Replaced" : "Wrote"} ${result.variables.join(", ")} in ${result.file} (mode 600; the private key is only there).`,
      `Public key: ${result.publicKey}`,
      `Subject: ${result.subject}`,
      "Restart the editor (or deploy the Pi) for push notifications to turn on; then Settings › Notifications on each device.",
    ].join("\n");
  },
};
