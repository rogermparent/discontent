/**
 * Claude Code's grant of the `recipes` tools (epic 44, E1): the 45
 * `.claude/settings.json` pre-approves and the curator skill's
 * `allowed-tools` lists. `test/agentTools.test.ts` holds the three lists
 * equal. The editor's open loop gets these less `AGENT_LOOP_HELD_BACK`
 * (54b): `AGENT_LOOP_TOOL_NAMES`, the 44.
 *
 * Spelled out rather than derived from `TOOL_NAMES`, so a new MCP tool
 * reaches the model only by a deliberate edit here (and in the settings and
 * the skill): a prompt a web page injects can only call what is named below.
 */
import type { ToolName } from "../../../mcp/registry";

export const AGENT_TOOL_NAMES = [
  "recipe_search",
  "recipe_list",
  "recipe_get",
  "page_inspect",
  "recipe_import",
  "page_inspect_list",
  "recipe_import_list",
  "recipe_create",
  "recipe_update",
  "recipe_set_image",
  "tag_list",
  "term_list",
  "term_get",
  "term_create",
  "term_update",
  "term_set_image",
  "term_assign",
  "term_rename",
  "group_list",
  "group_get",
  "group_create",
  "group_update",
  "group_set_items",
  "group_add_item",
  "group_remove_item",
  "featured_list",
  "feature",
  "inventory_get",
  "inventory_add",
  "inventory_remove",
  "inventory_makeable",
  "holiday_list",
  "holiday_get",
  "shopping_get",
  "shopping_add",
  "shopping_check",
  "shopping_remove",
  "git_status",
  "git_log",
  "git_show",
  "git_file_at",
  "git_diff",
  "git_fetch",
  "job_list",
  "job_get",
] as const satisfies readonly ToolName[];

/**
 * The 14 never offered to the model (E1): deletes, merges, the whole-list
 * replacements, the index rebuild and the git writes that rewind or publish.
 */
export const AGENT_HELD_BACK = [
  "recipe_delete",
  "group_delete",
  "term_delete",
  "term_merge",
  "unfeature",
  "reindex",
  "git_revert",
  "git_restore",
  "git_push",
  "git_pull",
  "git_sync",
  "inventory_set",
  "shopping_clear",
  "shopping_settings_set",
] as const satisfies readonly ToolName[];

export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

/**
 * 54b (d04, Db1): Claude Code's tools the editor's open loop is not given.
 * `group_set_items` replaces a group's whole item list: 52e's open-loop
 * run on Claude held one that would have overwritten the existing
 * Thanksgiving plan. Without it the loop makes a plan with `group_create`
 * and changes a named one a row at a time (`group_add_item`,
 * `group_remove_item`), so "whole-list replacements do not exist here" is
 * true. Claude Code and the MCP server keep it (D2), and a held call made
 * before 54b still applies on a person's Save (`heldCallTools`).
 */
export const AGENT_LOOP_HELD_BACK = [
  "group_set_items",
] as const satisfies readonly AgentToolName[];

const LOOP_HELD: ReadonlySet<string> = new Set(AGENT_LOOP_HELD_BACK);

/** What the editor's agent may be offered (54b): the 45 less `AGENT_LOOP_HELD_BACK`, in their order. */
export const AGENT_LOOP_TOOL_NAMES: readonly AgentToolName[] =
  AGENT_TOOL_NAMES.filter((name) => !LOOP_HELD.has(name));

/** The two tools that are not the `recipes` server's (E6). */
export const WEB_FETCH_TOOL = "web_fetch";
export const WEB_SEARCH_TOOL = "web_search";

/**
 * The writes only an intent's code may hold: replacing a whole shopping list,
 * and saving the same lines as a new one instead. They are no tool of the
 * `recipes` server (so no agent is offered a way to empty a list, E1's
 * `shopping_clear`), and no model names them: the shopping plan builds the
 * call, the page shows the list before and after, and a person's press runs it.
 */
export const CURATOR_ONLY_WRITES = [
  "shopping_replace",
  "shopping_list_new",
] as const;

export type CuratorOnlyWrite = (typeof CURATOR_ONLY_WRITES)[number];
