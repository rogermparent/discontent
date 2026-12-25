/**
 * The stores the core's shared tests run on, by a name a child process can be
 * given too. Postgres is here to hold the contract to a database across a
 * network; it runs only where `CORE_PG_URL` names one and `CORE_PG_CLIENT` the
 * `pg` package's entry file, since the repository does not depend on it.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { gitContent } from "@discontent/cms/store/gitContent";
import { lmdbIndex } from "@discontent/cms/store/lmdbIndex";
import { memoryIndex } from "@discontent/cms/store/memoryIndex";
import { sqliteContent } from "@discontent/cms/store/sqliteContent";
import { sqliteIndex } from "@discontent/cms/store/sqliteIndex";
import type {
  CollectionLayout,
  ContentStore,
  IndexStore,
} from "@discontent/cms/store/types";
import { postgresContent, postgresIndex } from "./corePostgres";

export type ContentKind = "git" | "sqlite" | "postgres";
export type IndexKind = "lmdb" | "sqlite" | "memory" | "postgres";

export const POSTGRES = Boolean(
  process.env.CORE_PG_URL && process.env.CORE_PG_CLIENT,
);

export const NOTES: CollectionLayout = {
  collection: "notes",
  directory: "notes/data",
  filename: "note.json",
  media: "uploads/notes",
};
export const TAGS: CollectionLayout = {
  collection: "tags",
  directory: "taxonomies/tag/data",
  filename: "term.json",
  media: "uploads/tag",
};

export function git(directory: string, ...args: string[]): string {
  const { status, stdout, stderr } = spawnSync("git", args, {
    cwd: directory,
    encoding: "utf8",
  });
  if (status !== 0) throw new Error(`git ${args.join(" ")}: ${stderr}`);
  return stdout;
}

export function initRepository(directory: string): void {
  mkdirSync(directory, { recursive: true });
  git(directory, "init", "-q", "-b", "main");
  git(directory, "config", "user.name", "Test Curator");
  git(directory, "config", "user.email", "curator@test.local");
  git(directory, "config", "commit.gpgsign", "false");
}

const schemaOf = (directory: string) =>
  `t${directory.replace(/[^a-z0-9]/gi, "").slice(-40)}`.toLowerCase();

/** Opens what is at `directory`; the caller made a git repository of it. */
export async function openContent(
  kind: ContentKind,
  directory: string,
  layouts: CollectionLayout[] = [NOTES, TAGS],
): Promise<ContentStore> {
  if (kind === "git") return gitContent({ directory, layouts });
  if (kind === "sqlite") {
    return sqliteContent({ file: join(directory, "content.sqlite") });
  }
  return postgresContent(schemaOf(directory));
}

export async function openIndex(
  kind: IndexKind,
  directory: string,
): Promise<IndexStore> {
  if (kind === "lmdb") {
    /* In a git repository the state and the lock stay out of the work tree. */
    return lmdbIndex({
      directory,
      locate: (space) =>
        space.startsWith("discontent-")
          ? join(directory, ".git", space)
          : join(directory, space),
      lockFile: join(directory, ".git", "discontent-index.lock"),
    });
  }
  if (kind === "sqlite") {
    return sqliteIndex({ file: join(directory, ".git", "index.sqlite") });
  }
  if (kind === "memory") return memoryIndex();
  return postgresIndex(schemaOf(directory));
}
