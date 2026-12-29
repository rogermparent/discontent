/**
 * The history page's reads and its buttons, for a site to bind once.
 *
 * As with `createGenericActions`, the site supplies who is asking (sign-in is
 * per app) and what to draw again; its own `"use server"` file exports thin
 * wrappers, which are the endpoints.
 */
import { z } from "zod";
import { ContentChangedError, ContentGoneError } from "../content/errors";
import { getContentDirectory } from "../fs/getContentDirectory";
import { MergeInProgressError } from "./commit";
import {
  backUp,
  HistoryRefusal,
  keepOutsideChanges,
  readHistoryState,
  setBackup,
  startHistory,
  stopBackup,
  type HistoryState,
} from "./keepHistory";
import {
  NoSuchVersionError,
  putBackVersion,
  PutBackRefusal,
  readSiteHistory,
  readSiteVersion,
  type HistoryItem,
  type HistoryKind,
  type SiteHistory,
  type SiteVersion,
} from "./siteHistory";
import { RepositoryBusyError } from "./writeLock";

export type HistoryOutcome =
  | { ok: true }
  /** Something else saved it since the page was read. */
  | { changed: true }
  | { error: string };

interface Author {
  name: string;
  email: string;
}

export interface HistoryActionsConfig {
  kinds: readonly HistoryKind[];
  /** Null refuses. A site without sign-in answers `{}`. */
  authenticate(): Promise<{ email?: string } | null>;
  /** Draw everything again: what was put back can be on any page. */
  revalidate(): void;
  /** `derivedContentPaths` of the site's types. */
  ignore: string;
  /** Whose name a save carries where git has none. */
  committer: string;
  /** Once started: copy in what the site keeps outside its content. */
  onStart?(): Promise<void>;
}

const PutBackInput = z.strictObject({
  commit: z.string().min(1).max(64),
  kind: z.string().min(1).max(40),
  slug: z.string().min(1).max(300),
  parts: z.array(z.string().max(60)).max(60),
  base: z.string().min(1).max(64).optional(),
});

function refusal(error: unknown): HistoryOutcome {
  if (error instanceof ContentChangedError) return { changed: true };
  if (error instanceof ContentGoneError) {
    return {
      error:
        "It was deleted since you opened this page, so nothing was put back.",
    };
  }
  if (
    error instanceof HistoryRefusal ||
    error instanceof PutBackRefusal ||
    error instanceof NoSuchVersionError ||
    error instanceof RepositoryBusyError ||
    error instanceof MergeInProgressError
  ) {
    return { error: error.message };
  }
  console.error("[history]", error);
  return { error: "Something went wrong, so nothing was changed." };
}

export function createHistoryActions(config: HistoryActionsConfig) {
  /** Signed in, on the site's own folder, and the pages drawn again. */
  async function act(
    run: (contentDirectory: string, author?: Author) => Promise<unknown>,
  ): Promise<HistoryOutcome> {
    const who = await config.authenticate();
    if (!who) return { error: "Sign in first." };
    try {
      await run(
        getContentDirectory(),
        who.email ? { name: who.email, email: who.email } : undefined,
      );
      return { ok: true };
    } catch (error) {
      return refusal(error);
    } finally {
      config.revalidate();
    }
  }

  const keep = (contentDirectory: string, author?: Author) =>
    keepOutsideChanges(contentDirectory, { ignore: config.ignore, author });

  return {
    start: () =>
      act(async (contentDirectory, author) => {
        await startHistory(contentDirectory, {
          ignore: config.ignore,
          committer: config.committer,
          author,
        });
        await config.onStart?.();
      }),
    keepOutside: () => act(keep),
    putBack: (input: unknown) =>
      act(async (contentDirectory, author) => {
        const parsed = PutBackInput.safeParse(input);
        if (!parsed.success) throw new NoSuchVersionError();
        return putBackVersion(
          contentDirectory,
          config.kinds,
          parsed.data,
          author,
        );
      }),
    setBackup: (typed: unknown) =>
      act((contentDirectory) =>
        setBackup(contentDirectory, typeof typed === "string" ? typed : ""),
      ),
    backUp: () =>
      act(async (contentDirectory, author) => {
        await keep(contentDirectory, author);
        await backUp(contentDirectory);
      }),
    stopBackup: () => act(stopBackup),
  };
}

/* --- the page -------------------------------------------------------------- */

type Search = Record<string, string | string[] | undefined>;

/** `page/about`, when it names one of the site's kinds. */
function itemOf(
  kinds: readonly HistoryKind[],
  value: string | string[] | undefined,
): HistoryItem | undefined {
  if (typeof value !== "string") return undefined;
  const at = value.indexOf("/");
  const [kind, slug] = [value.slice(0, at), value.slice(at + 1)];
  return slug && kinds.some(({ id }) => id === kind)
    ? { kind, slug }
    : undefined;
}

export type HistoryPageData =
  | { view: "version"; version: SiteVersion }
  | {
      view: "list";
      state: HistoryState;
      history: SiteHistory;
      item?: HistoryItem;
      done: boolean;
    };

/**
 * What `/history` shows: the list (`?item=page/about` for one thing's,
 * `?show=all` for the rest), or with `?version=<commit>&item=…` what that
 * save replaced. Undefined when it names no such version.
 */
export async function readHistoryPage(
  kinds: readonly HistoryKind[],
  search: Search,
  me?: string,
): Promise<HistoryPageData | undefined> {
  const contentDirectory = getContentDirectory();
  const item = itemOf(kinds, search.item);
  if (search.version !== undefined) {
    if (typeof search.version !== "string" || !item) return undefined;
    try {
      const version = await readSiteVersion(contentDirectory, kinds, {
        ...item,
        commit: search.version,
      });
      return { view: "version", version };
    } catch (error) {
      if (error instanceof NoSuchVersionError) return undefined;
      throw error;
    }
  }
  const [state, history] = await Promise.all([
    readHistoryState(contentDirectory),
    readSiteHistory(contentDirectory, kinds, {
      item,
      me,
      all: search.show === "all",
    }),
  ]);
  return {
    view: "list",
    state,
    history,
    ...(item ? { item } : {}),
    done: search.done !== undefined,
  };
}
