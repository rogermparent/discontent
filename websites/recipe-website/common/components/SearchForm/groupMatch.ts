import type { GroupSearchEntry } from "../../controller/data/readGroupSearchCorpus";
import { fieldMatches, fold, parseQuery } from "./queryLanguage";

/**
 * The groups whose name or description holds every bare word of `query`.
 *
 * The words as typed, a tool's name among them: "slow cooker" is a filter on
 * the recipes, and still what a collection called "Slow Cooker Suppers" is
 * found by. A typed filter (`tag:dessert`, `tool:blender`) selects no group.
 */
export function groupsMatching<
  G extends Pick<GroupSearchEntry, "name" | "description">,
>(groups: G[], query: string): G[] {
  const { text } = parseQuery(query, { plainTools: false });
  const words = fold(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return groups.filter(({ name, description }) =>
    words.every(
      (word) =>
        fieldMatches(name, word) ||
        (!!description && fieldMatches(description, word)),
    ),
  );
}
