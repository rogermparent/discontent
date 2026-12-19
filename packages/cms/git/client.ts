/**
 * Every `simple-git` the engine and the editor run is made here (wave 2d,
 * simple-git 4).
 *
 * simple-git 4 removes from each git child's environment every inherited
 * variable git reads — any `GIT_*`, and `EDITOR`, `VISUAL`, `PAGER`,
 * `SSH_ASKPASS`, `PREFIX` — unless it is named in the `allowEnvironment`
 * option, and rejects the task when `.env()` hands it one that is not named
 * (simple-git's docs/RELEASE-NOTES-V4.md, "Environment Variable Filtering";
 * docs/PLUGIN-UNSAFE-ACTIONS.md, "Allow Environment": "From 4.1, naming a
 * variable in `allowEnvironment` is enough to use it"). A plain
 * `simpleGit()` therefore no longer runs git with the environment the
 * process was started with, while the engine's own commits (`runGit`,
 * `run.ts`) and git-annex (`execFile`, `annex.ts`) still do.
 *
 * `INHERITED_GIT_ENV` is the short list of those variables we rely on; each
 * passes through to every git made here, and nothing else does. Left off on
 * purpose, so simple-git keeps stripping them:
 *
 * - `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE` — inherited, they come from
 *   a git hook the CLI was run from and would point git at another
 *   repository or index (`run.ts` strips them for the same reason). The one
 *   call that wants a scratch index adds `GIT_INDEX_FILE` itself
 *   (`gitWithEnv`).
 * - `GIT_ASKPASS`, `SSH_ASKPASS`, `GIT_TERMINAL_PROMPT` — the content remotes
 *   are ssh with keys; nothing here prompts, and a server has no one to ask.
 * - `EDITOR`, `VISUAL`, `GIT_EDITOR`, `GIT_SEQUENCE_EDITOR`, `PAGER`,
 *   `GIT_PAGER` — every command run here is non-interactive (`--no-edit`).
 * - `GIT_CONFIG_COUNT` / `_KEY_n` / `_VALUE_n`, `GIT_CONFIG_PARAMETERS`,
 *   `GIT_EXEC_PATH`, `GIT_TEMPLATE_DIR`, `GIT_PROXY_COMMAND`,
 *   `GIT_EXTERNAL_DIFF`, the `GIT_TRACE*` family — nothing sets them for us.
 */
import { simpleGit, type SimpleGit, type SimpleGitOptions } from "simple-git";
import { isGuardedEnvKey } from "@simple-git/argv-parser";

export const INHERITED_GIT_ENV = [
  /*
   * The Pi's container is started with
   * `-e GIT_SSH_COMMAND="ssh -o User=<the Pi user>"` (deploy/pi/run.sh): the
   * image's passwd names `editor`, so without it /git's fetch, pull and push
   * and the sync log in as a user the workstation does not know. The sync
   * also defers to it (`syncSshCommand`), so git must see it.
   */
  "GIT_SSH_COMMAND",
  /* The older way to name the ssh program; `syncSshCommand` defers to it too. */
  "GIT_SSH",
  /*
   * A committer from the environment: `assertCommitIdentity` accepts
   * `GIT_COMMITTER_EMAIL` and `NoGitIdentityError` tells the person to
   * export it. Revert, merge and pull commit through simple-git, so they
   * must see the identity the engine's own commits (`runGit`) see.
   */
  "GIT_COMMITTER_NAME",
  "GIT_COMMITTER_EMAIL",
  /* The author half of that identity, for the same commits. */
  "GIT_AUTHOR_NAME",
  "GIT_AUTHOR_EMAIL",
  /*
   * Which config files git reads. The identity preflight reads `user.email`
   * through simple-git while the commit runs through `runGit`, which
   * inherits these: both must read the same files. The tests use them to
   * take every identity away (`GIT_CONFIG_GLOBAL=/dev/null`,
   * `GIT_CONFIG_NOSYSTEM=1`).
   */
  "GIT_CONFIG_GLOBAL",
  "GIT_CONFIG_NOSYSTEM",
] as const;

/**
 * Whether simple-git 4 strips (inherited) or refuses (in `.env()`) `key`
 * unless allowed: any `GIT_*`, and the others git reads (`EDITOR`, `PAGER`
 * …). simple-git's own test, not a copy of its list: argv-parser exports it
 * for this (simple-git CHANGELOG 4.1.0), so a later guarded name is dropped
 * here rather than handed to `.env()` to throw. `test/gitEnv.test.ts` checks
 * that this package resolves the argv-parser simple-git itself uses.
 */
export function isGuardedGitEnv(key: string): boolean {
  return isGuardedEnvKey(key);
}

const INHERITED = new Set<string>(INHERITED_GIT_ENV);

type GitOptions = Partial<SimpleGitOptions>;

/**
 * `simpleGit(options)`, with `INHERITED_GIT_ENV` let through from the
 * process's environment. Use it for every git the engine or the editor runs
 * on a content repository.
 */
export function contentGit(options: string | GitOptions = {}): SimpleGit {
  const base: GitOptions =
    typeof options === "string" ? { baseDir: options } : options;
  return simpleGit({
    ...base,
    allowEnvironment: [...INHERITED_GIT_ENV, ...(base.allowEnvironment ?? [])],
  });
}

/**
 * A `contentGit` that runs with `inherited` (the process's environment) plus
 * `added`, for the calls that add a variable of their own: the author for a
 * revert or merge, a scratch `GIT_INDEX_FILE`, sync's ssh keepalives.
 *
 * `.env()` replaces the child's whole environment, and simple-git 4 refuses
 * any guarded variable in it that `allowEnvironment` does not name. So the
 * inherited part keeps what is not guarded and what `INHERITED_GIT_ENV`
 * names, and drops the rest (a shell's `EDITOR`, a hook's `GIT_DIR`) — the
 * same set a plain `contentGit` would let through. What the caller adds is
 * allowed by being added: each name is written at the call site, with the
 * reason beside it.
 */
export function gitWithEnv(
  options: GitOptions,
  added: Record<string, string>,
  inherited: NodeJS.ProcessEnv = process.env,
): SimpleGit {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(inherited)) {
    if (value === undefined) continue;
    if (isGuardedGitEnv(key) && !INHERITED.has(key.trim().toUpperCase())) {
      continue;
    }
    env[key] = value;
  }
  return contentGit({
    ...options,
    allowEnvironment: [
      ...(options.allowEnvironment ?? []),
      ...Object.keys(added),
    ],
  }).env({ ...env, ...added });
}
