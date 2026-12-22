/**
 * `recipes migrate-slugs [--apply]` (slug refs): every stored tag as its
 * term's slug, and a term record for every tag in use. A dry run by default:
 * per-file changes, the records it would create, and a summary. `--apply`
 * writes it all as one commit through the engine's write lock. Idempotent.
 * Runs on a named content directory (`CONTENT_DIRECTORY` / `--content-dir`),
 * never over HTTP; an apply takes `--notify` (a running editor refreshes
 * after) or `--editor-stopped` (none serves it), and refuses without one.
 */
import {
  formatMigrateSlugs,
  type MigrateSlugsResult,
} from "../../controller/curation/migrateSlugs";
import { booleanOption, type CommandDef } from "./types";

export const migrateSlugsCommand: CommandDef<MigrateSlugsResult> = {
  name: "migrate-slugs",
  usage:
    "recipes migrate-slugs [--apply (--notify | --editor-stopped)]\n" +
    "  Store every recipe's and group's tags as term slugs (\"bean salads\" →\n" +
    "  bean-salads; a name a term has as label or alias → that term's slug) and\n" +
    "  create a term record for every tag in use that has none, labelled as\n" +
    "  first written. Without --apply nothing is written: it prints each file's\n" +
    "  change, the records to create and a summary. --apply writes everything\n" +
    "  as one commit, to a named content directory (--content-dir or\n" +
    "  CONTENT_DIRECTORY), with --notify so a running editor refreshes after,\n" +
    "  or --editor-stopped to say none serves it. A second run reports\n" +
    "  nothing. Local only. --json:\n" +
    "  {applied, dryRun, scanned, files: [{type, slug, path, before, after}], rewrites,\n" +
    "  tagsRewritten, termsToCreate: [{slug, label, parent?, uses, accented?}],\n" +
    "  missingRecords,\n" +
    "  choiceKeysToAdd, commit?}.",
  options: {
    apply: { type: "boolean" },
    "editor-stopped": { type: "boolean" },
  },
  write: true,
  async run({ backend, options }) {
    return backend.migrateSlugs({
      apply: booleanOption(options, "apply"),
      editorStopped: booleanOption(options, "editor-stopped"),
    });
  },
  format: formatMigrateSlugs,
  exitCode: (result) => (result.missingRecords.length > 0 ? 1 : 0),
};

export default migrateSlugsCommand;
