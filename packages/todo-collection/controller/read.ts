import { freshenIndexes } from "@discontent/cms/content/freshenIndexes";
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import type { ContentTypeConfig } from "@discontent/cms/content/types";
import { readTimeline, type Timeline } from "@discontent/cms/git/timeline";
import { RepositoryBusyError } from "@discontent/cms/git/writeLock";
import {
  listConfig,
  planConfig,
  templateConfig,
  todoConfig,
  todoTypes,
  togetherConfig,
} from "./config";
import { readCopyState, type CopyState } from "./copy";
import type { Now, WithId } from "./types";

async function all<T>(
  config: ContentTypeConfig<T, T, [number, string]>,
  contentDirectory: string,
): Promise<WithId<T>[]> {
  const { entries } = await readContentIndex({
    config,
    contentDirectory,
    reverse: false,
  });
  return entries.map(({ key, value }) => ({ ...value, id: key[1] }));
}

export async function readNow(contentDirectory: string): Promise<Now> {
  const [lists, todos, together, plans, templates] = await Promise.all([
    all(listConfig, contentDirectory),
    all(todoConfig, contentDirectory),
    all(togetherConfig, contentDirectory),
    all(planConfig, contentDirectory),
    all(templateConfig, contentDirectory),
  ]);
  return { lists, todos, together, plans, templates };
}

/** Everything a page draws: the lists now, all they ever were, and the copy. */
export interface TodoData {
  now: Now;
  timeline: Timeline;
  copy: CopyState;
}

export async function readTodoData(
  contentDirectory: string,
): Promise<TodoData> {
  /* A copy that was only just cloned, or changed by hand, has old lists. */
  await freshenIndexes(todoTypes, contentDirectory).catch((error) => {
    if (!(error instanceof RepositoryBusyError)) throw error;
  });
  const [now, timeline, copy] = await Promise.all([
    readNow(contentDirectory),
    readTimeline(contentDirectory, todoTypes),
    readCopyState(contentDirectory),
  ]);
  return { now, timeline, copy };
}
