/**
 * Held writes (epic 48, 48b, Db1): on the curator page a run's writes wait
 * for the person. A write tool the model calls is not run; it answers the
 * model that it is held — with a dry run's answer where the tool has one
 * (`DRY_RUN_TOOLS`), so an import still says what it would make — and the
 * call stays in the transcript for the review, which applies it exactly as
 * asked (a `term_assign`'s `add` may be narrowed, never widened) when the
 * person saves it. Memory "AI changes need approval": every model-made
 * change in the editor is marked and approved before it is written — but
 * for Roger's one exception (53b, w02): an online pick from a preferred
 * source, approved by the curator itself and marked so (`HeldAutoApproval`).
 *
 * Pure and browser-safe (type imports only): the page reads the held calls
 * and their decisions with it; the server applies them (`review.ts`).
 */
import type { TranscriptRecord } from "./transcript";
import type {
  AgentHeld,
  AgentMessage,
  AgentToolCall,
  AgentToolResultMessage,
  AgentWriteSummary,
} from "./types";
import { CURATOR_ONLY_WRITES, type AgentToolName } from "./tools/names";

/**
 * The writes a held run holds: every tool of the grant (E1) the registry
 * marks as not read-only, but `git_fetch`, which moves only the remote's
 * refs (CLAUDE.md: pre-approved for that reason). `test/curatorHeld.test.ts`
 * holds this list to the registry's annotations, so a new write tool is
 * held unless it is added here deliberately as a read.
 */
export const HELD_WRITE_TOOLS = [
  "recipe_import",
  "recipe_import_list",
  "recipe_create",
  "recipe_update",
  "recipe_set_image",
  "term_create",
  "term_update",
  "term_set_image",
  "term_assign",
  "term_rename",
  "group_create",
  "group_update",
  "group_set_items",
  "group_add_item",
  "group_remove_item",
  "feature",
  "inventory_add",
  "inventory_remove",
  "shopping_add",
  "shopping_check",
  "shopping_remove",
] as const satisfies readonly AgentToolName[];

/** The one write of the grant that is not held: it writes no content. */
export const UNHELD_WRITES = ["git_fetch"] as const;

/* Beside the grant's, the two writes only an intent's code holds. */
const HELD: ReadonlySet<string> = new Set([
  ...HELD_WRITE_TOOLS,
  ...CURATOR_ONLY_WRITES,
]);

/** Whether a held run holds `name`. */
export function isHeldTool(name: string): boolean {
  return HELD.has(name);
}

/**
 * The held writes that take `dryRun`: held, they run as a dry run and the
 * model reads its answer (the slug an import would land at, a create's
 * record) inside the held one.
 */
export const DRY_RUN_TOOLS: ReadonlySet<string> = new Set([
  "recipe_import",
  "recipe_import_list",
  "recipe_create",
  "recipe_update",
]);

/** The held writes whose dry run reads a web page: its answer is page text (E7). */
export const PAGE_TEXT_DRY_RUNS: ReadonlySet<string> = new Set([
  "recipe_import",
  "recipe_import_list",
]);

/** What a held call answers the model (Db1), besides `held: true`. */
export const HELD_NOTE =
  "Held for the person's review: nothing was written. It runs exactly as you asked when they approve it on the curator page. Treat it as proposed, not done: don't call it again, and don't read it back — a recipe it would make does not exist yet.";

/**
 * Said with a held import whose dry run left the page's notes unread (51b
 * review 7, Db4): what is approved may carry notes the preview did not.
 */
export const HELD_NOTES_NOTE =
  "The page's notes were not read for this preview; the import reads them when it is approved.";

/** The held answer's mark: `{held: true, note, dryRun?, …}`. */
export function isHeldAnswer(value: unknown): value is {
  held: true;
  note: string;
  dryRun?: unknown;
} {
  return isObject(value) && value.held === true;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/** A preview's name is cut to this (it is the page's words). */
const PREVIEW_NAME_MAX = 120;
/** A batch preview lists at most this many recipes. */
const PREVIEW_RECIPES_MAX = 24;

function name(value: unknown): string | undefined {
  const text = str(value);
  return text && text.length > PREVIEW_NAME_MAX
    ? `${text.slice(0, PREVIEW_NAME_MAX)}…`
    : text;
}

/**
 * What the review shows of a held call (Db1), from its **uncut** answer
 * (as a write's summary is, 44d): the slug and name a create or import
 * would write, a batch's recipes, a `term_assign`'s split. Empty fields are
 * left out.
 */
export function heldPreview(
  tool: string,
  input: unknown,
  answer: unknown,
): AgentHeld {
  const args = isObject(input) ? input : {};
  const dry = isHeldAnswer(answer) ? answer.dryRun : undefined;
  const out: AgentHeld = {};
  const recipe = isObject(args.recipe) ? args.recipe : undefined;
  const url = str(args.url);
  if (url) out.url = url;
  if (tool === "recipe_create" && recipe) {
    const named = name(recipe.name);
    if (named) out.name = named;
  }
  if (isObject(dry)) {
    const slug = str(dry.slug);
    if (slug) out.slug = slug;
    if (dry.conflict === true) out.conflict = true;
    const dryRecipe = isObject(dry.recipe)
      ? dry.recipe
      : isObject(dry.draft)
        ? dry.draft
        : undefined;
    const named = name(dryRecipe?.name);
    if (named && !out.name) out.name = named;
    /* 62a: a linked batch's parent — the recipe page it reads. */
    if (tool === "recipe_import_list" && args.linked === true && !out.name) {
      const parent = name(dry.title);
      if (parent) out.name = parent;
    }
    const list = Array.isArray(dry.recipes)
      ? dry.recipes
      : Array.isArray(dry.results)
        ? dry.results
        : undefined;
    if (list) {
      const recipes = list.filter(isObject).flatMap((item) => {
        const itemName = name(item.name);
        if (!itemName) return [];
        const slug = str(item.slug);
        const status = str(item.status);
        return [
          {
            name: itemName,
            ...(slug ? { slug } : {}),
            ...(status ? { status } : {}),
          },
        ];
      });
      if (recipes.length) out.recipes = recipes.slice(0, PREVIEW_RECIPES_MAX);
    }
  }
  if (
    isHeldAnswer(answer) &&
    (answer as { notesOnApproval?: unknown }).notesOnApproval === true
  ) {
    out.notesOnApproval = true;
  }
  if (tool === "term_assign" && isHeldAnswer(answer)) {
    const split = answer as unknown as Record<string, unknown>;
    for (const key of ["wouldAdd", "alreadyTagged", "missing"] as const) {
      const list = strings(split[key]);
      if (list.length) out[key] = list;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Phrases                                                              */
/* ------------------------------------------------------------------ */

function site(url: unknown): string | undefined {
  const text = str(url);
  if (!text) return undefined;
  try {
    return new URL(text).hostname.replace(/^www\./, "") || undefined;
  } catch {
    return undefined;
  }
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

function quoted(text: string, max = 50): string {
  const line = text.replace(/\s+/g, " ").trim();
  return `“${line.length > max ? `${line.slice(0, max - 1)}…` : line}”`;
}

/** 50d: " “Thanksgiving”" for a shopping call on a saved list; "" for main. */
function onList(input: Record<string, unknown>): string {
  const list = str(input.list);
  return list && list.toLowerCase() !== "main" ? ` ${quoted(list)}` : "";
}

/**
 * A held call in words, as a proposal (Db1): "Create “Pork Braise”",
 * "Import from example.com", "Tag 2 recipes middle-eastern". `names` turns
 * a recipe slug into its name where the conversation said it.
 */
export function heldPhrase(
  call: Pick<AgentToolCall, "name" | "input">,
  held: AgentHeld = {},
  names?: ReadonlyMap<string, string>,
): string {
  const input = isObject(call.input) ? call.input : {};
  const slug = str(input.slug);
  const recipeWords = (value: string) => {
    const known = names?.get(value);
    return known ? quoted(known) : value;
  };
  switch (call.name) {
    case "recipe_create": {
      const recipe = isObject(input.recipe) ? input.recipe : {};
      const named = str(recipe.name) ?? held.name;
      return named ? `Create ${quoted(named)}` : "Create a recipe";
    }
    case "recipe_import": {
      const from = site(input.url) ?? site(input.source);
      if (held.recipes?.length && held.recipes.length > 1) {
        return `Import ${plural(held.recipes.length, "recipe")}${from ? ` from ${from}` : ""}`;
      }
      if (held.name) {
        return `Import ${quoted(held.name)}${from ? ` from ${from}` : ""}`;
      }
      if (str(input.text)) return "Import pasted text";
      return from ? `Import a recipe from ${from}` : "Import a recipe";
    }
    case "recipe_import_list": {
      /* 62m review 6: pasted links, no list page. */
      if (Array.isArray(input.links)) {
        return `Import ${plural(input.links.length, "link")}`;
      }
      const from = site(input.url);
      /* 62a: a recipe page's linked recipes; `writeParent` also rewrites
       * the stored recipe's lines when it is approved (Da4). */
      if (input.linked === true) {
        const parent = held.name ? quoted(held.name) : from;
        return `Import linked recipes${parent ? ` from ${parent}` : ""}${input.writeParent === true ? ", and link its stored recipe's lines" : ""}`;
      }
      return `Import from a roundup${from ? ` on ${from}` : ""}`;
    }
    case "recipe_update":
      /* 65i2: the ready intent's update, stamped with what it was held
       * against, says what it is for. */
      if (held.expectRecipe) {
        const named = held.name ? quoted(held.name) : slug && recipeWords(slug);
        return named
          ? `Get ${named} ready to cook`
          : "Get a recipe ready to cook";
      }
      return slug ? `Update ${recipeWords(slug)}` : "Update a recipe";
    case "recipe_set_image":
      return slug
        ? `Set the picture of ${recipeWords(slug)}`
        : "Set a recipe's picture";
    case "term_create": {
      const term = isObject(input.term) ? input.term : {};
      const label = str(term.label) ?? str(term.slug);
      return label ? `Create the term ${label}` : "Create a term";
    }
    case "term_update":
      return slug ? `Update the term ${slug}` : "Update a term";
    case "term_set_image":
      return slug
        ? `Set the picture of the term ${slug}`
        : "Set a term's picture";
    case "term_rename":
      return slug && str(input.to)
        ? `Rename the term ${slug} to ${String(input.to)}`
        : "Rename a term";
    case "term_assign": {
      const what = input.type === "group" ? "plan" : "recipe";
      const adds = strings(input.add).length;
      const removes = strings(input.remove).length;
      const term = slug ? ` ${slug}` : "";
      const parts: string[] = [];
      if (adds > 0) parts.push(`Tag ${plural(adds, what)}${term}`);
      if (removes > 0) {
        parts.push(
          `${adds > 0 ? "untag" : "Untag"} ${plural(removes, what)}${adds > 0 ? "" : term}`,
        );
      }
      return parts.join("; ") || `Tag${term}`;
    }
    case "group_create": {
      const group = isObject(input.group) ? input.group : {};
      const named = str(group.name);
      return named ? `Make the plan ${quoted(named)}` : "Make a plan";
    }
    /* 56c: Replace — the whole list, so said so; the plan by its name when
     * the plan's code held it (review 7), else its slug. */
    case "group_set_items": {
      const group = held.name ? quoted(held.name) : str(input.group);
      return group
        ? `Replace the dishes of the plan ${group}`
        : "Replace a plan's dishes";
    }
    case "group_update":
    case "group_add_item":
    case "group_remove_item":
      return slug ? `Change the plan ${slug}` : "Change a plan";
    case "feature":
      return "Put something on the homepage";
    case "inventory_add":
      return "Add to what's on hand";
    case "inventory_remove":
      return "Take things off what's on hand";
    /* 50d: a saved list is named; the main list reads as before. */
    case "shopping_add":
      return held.afterPlan
        ? `Add the plan${held.name ? ` ${quoted(held.name)}` : ""} to the shopping list${onList(input)}`
        : `Add to the shopping list${onList(input)}`;
    case "shopping_check":
      return `Tick the shopping list${onList(input)}`;
    case "shopping_remove":
      return `Take things off the shopping list${onList(input)}`;
    case "shopping_replace":
      return held.name && str(input.list)
        ? `Replace the shopping list ${quoted(held.name)}`
        : "Replace the shopping list";
    case "shopping_list_new":
      return str(input.name)
        ? `Make the shopping list ${quoted(String(input.name))}`
        : "Make a new shopping list";
    default:
      return `Run ${call.name}`;
  }
}

/* ------------------------------------------------------------------ */
/* The review                                                           */
/* ------------------------------------------------------------------ */

/** How a held call stands: waiting, or what the person decided. */
export type HeldState =
  | "pending"
  | "applied"
  | "discarded"
  | "failed"
  /**
   * 48b review: the run the call was made in has been pruned, and its
   * decision with it — so it is neither pending nor appliable any more.
   */
  | "expired"
  /**
   * 62k: an Import the person clicked, running as its own import job
   * (`HeldDecision.job`) — waiting in the machine-wide queue, or importing.
   * It becomes `applied` or `failed` when that job ends, whether or not
   * anyone is looking.
   */
  | "queued";

/**
 * 53b (w02, D4): a held import the curator approved itself — the one
 * exception Roger made to "a person approves every model-made change". A
 * held `recipe_import` of an online run, from a site in Settings › Preferred
 * sources, that passed "already have" and that the model picked with a
 * reason, is applied at the end of the run through the review's own path
 * (`runHeldCall`) and marked with this, never as the person's.
 */
export interface HeldAutoApproval {
  by: "curator";
  rule: "preferred-source";
  /** The preferred source it came from (a registrable domain). */
  site: string;
}

/**
 * 53b: "saved as “x” (“y” is taken by your Pulled Pork, from
 * thenoshery.com)" — what a renamed proposal says, here and on its card.
 */
export function renamedWords(
  slug: string,
  from: string,
  takenBy: { name: string; site?: string; pick?: true },
  { held = true }: { held?: boolean } = {},
): string {
  return `${held ? "would be saved" : "saved"} as “${slug}” (“${from}” is taken by ${takenWhose(takenBy)})`;
}

/** Who holds a taken slug, in words: "your Pulled Pork, from x.com". */
function takenWhose(takenBy: {
  name: string;
  site?: string;
  pick?: true;
}): string {
  return `${takenBy.pick ? "" : "your "}${takenBy.name}${takenBy.site ? `, from ${takenBy.site}` : ""}${takenBy.pick ? ", another pick of this run" : ""}`;
}

/**
 * 54a (review finding 4): an import saved under the slug the person chose
 * — "Imported as “x-site”, as you chose: “x” is your Pulled Pork, from
 * thenoshery.com". `lead` replaces "Imported" ("saved").
 */
export function chosenWords(
  slug: string,
  from: string,
  takenBy?: { name: string; site?: string; pick?: true },
  lead = "Imported",
): string {
  return `${lead} as “${slug}”, as you chose: “${from}” ${takenBy ? `is ${takenWhose(takenBy)}` : "was taken"}`;
}

/**
 * 54a: "“x” is taken by your Pulled Pork, from thenoshery.com: it can be
 * imported as “x-site”" — what a held import whose slug is taken says, on
 * its card and in the answer, when the curator does not rename it itself.
 */
export function takenWords(
  slug: string,
  takenBy: { name: string; site?: string; pick?: true },
  offer?: string,
): string {
  return `“${slug}” is taken by ${takenWhose(takenBy)}${offer ? `: it can be imported as “${offer}”` : ""}`;
}

/**
 * 53e (De4): "Meets “potatoes”; misses “saltine crumb coating”." — what the
 * pick said a proposal meets of the ask's constraints, here and on its
 * card. Empty when the pick judged nothing.
 */
export function meetsWords(
  meets: readonly string[] = [],
  misses: readonly string[] = [],
): string {
  const quoted = (list: readonly string[]) =>
    list.map((item) => `“${item}”`).join(", ");
  if (meets.length > 0 && misses.length > 0) {
    return `Meets ${quoted(meets)}; misses ${quoted(misses)}.`;
  }
  if (meets.length > 0) return `Meets ${quoted(meets)}.`;
  if (misses.length > 0) return `Misses ${quoted(misses)}.`;
  return "";
}

/** How a call the curator approved itself reads, wherever it is shown. */
export const AUTO_APPROVED_WORDS =
  "Imported — preferred source, approved by the curator";

/**
 * A person's decision on one held call (Db2), as `<job>.review.json`
 * keeps it beside the job the call was made in — or the curator's own
 * (53b: `auto`).
 */
export interface HeldDecision {
  state: Exclude<HeldState, "pending">;
  /** When it was decided (epoch ms). */
  at: number;
  /** Who decided (the signed-in person's email), when known. */
  by?: string;
  /** 53b: the curator applied it itself, from a preferred source. */
  auto?: HeldAutoApproval;
  /** 53b: the commit an auto-approved import wrote (for Undo in Git). */
  commit?: string;
  /**
   * 53b: the slug an import was held at, which another recipe took before
   * it was applied: it was saved at e06's `<slug>-<site>` (its `input`).
   */
  renamedFrom?: string;
  /**
   * 54a: the person chose that other slug ("Import as …", or 53b's retry),
   * with what held the one it was held at (`takenBy`).
   */
  chosen?: true;
  takenBy?: { slug: string; name: string; site?: string; pick?: true };
  /** The input it ran with, when it differs from the model's (a narrowed `add`). */
  input?: unknown;
  /** What it wrote (applied): `changes.ts`'s summary of the real result. */
  summary?: AgentWriteSummary;
  /** Why it failed, in the tool's words. */
  error?: string;
  /**
   * 62k: the import job a queued Import runs as (once it has started), kept
   * when it ends: the card's state is read from it.
   */
  job?: string;
}

/** A review file's contents: decisions by call id. */
export interface HeldReviewFile {
  v: 1;
  calls: Record<string, HeldDecision>;
}

/** One held call of a conversation, with the job it was made in. */
export interface HeldCall {
  /** The tool call's id. */
  id: string;
  /** The run (job) the call was made in: its review file holds the decision. */
  job: string;
  tool: string;
  input: unknown;
  held: AgentHeld;
  /** When it was held (the result record's time). */
  t: string;
}

/** A coerced path's steps: `sections[0].lines` → `sections`, 0, `lines`. */
function pathSteps(path: string): (string | number)[] {
  return [...path.matchAll(/([^.[\]]+)|\[(\d+)\]/g)].map((match) =>
    match[2] !== undefined ? Number(match[2]) : match[1],
  );
}

/**
 * 52a: `input` with the JSON text at each of `paths` parsed, as the loop
 * ran the call (`coerceInput`): what a held write's review shows and
 * applies. A path that no longer leads to a parsable string is skipped.
 * `input` itself is never changed.
 */
export function unwrapPaths(input: unknown, paths: readonly string[]): unknown {
  const at = (value: unknown, steps: (string | number)[]): unknown => {
    if (steps.length === 0) {
      if (typeof value !== "string") return value;
      try {
        return JSON.parse(value);
      } catch {
        return value;
      }
    }
    const [step, ...rest] = steps;
    if (typeof step === "number" && Array.isArray(value)) {
      if (step >= value.length) return value;
      const copy = [...value];
      copy[step] = at(value[step], rest);
      return copy;
    }
    if (typeof step === "string" && isObject(value) && step in value) {
      return { ...value, [step]: at(value[step], rest) };
    }
    return value;
  };
  return paths.reduce(
    (value, path) => at(value, path === "input" ? [] : pathSteps(path)),
    input,
  );
}

/**
 * The held calls of a conversation's records, in order (Db1): each tool
 * result with `held`, paired with its call. A follow-up's transcript holds
 * every earlier run's (Ec3), each record keeping its own `job`.
 */
export function heldCalls(records: readonly TranscriptRecord[]): HeldCall[] {
  const calls = new Map<string, AgentToolCall>();
  const out: HeldCall[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    if (record.type !== "message") continue;
    const { message } = record;
    if (message.role === "assistant") {
      for (const call of message.toolCalls) calls.set(call.id, call);
      continue;
    }
    if (message.role !== "tool" || !message.held) continue;
    const call = calls.get(message.toolCallId);
    if (!call || seen.has(call.id)) continue;
    seen.add(call.id);
    out.push({
      id: call.id,
      job: record.job,
      tool: call.name,
      input: message.coerced
        ? unwrapPaths(call.input, message.coerced)
        : call.input,
      held: message.held,
      t: record.t,
    });
  }
  return out;
}

/**
 * 56c: each held call's other choice, both ways ("Replace Christmas
 * Baking" ↔ "Save as a new plan"), from the later call's `alternativeTo`.
 * A review saves one of a pair at most.
 */
export function alternativePairs(
  calls: readonly Pick<HeldCall, "id" | "held">[],
): Map<string, string> {
  const ids = new Set(calls.map((call) => call.id));
  const pairs = new Map<string, string>();
  for (const call of calls) {
    const other = call.held.alternativeTo;
    if (!other || other === call.id || !ids.has(other)) continue;
    pairs.set(call.id, other);
    pairs.set(other, call.id);
  }
  return pairs;
}

/**
 * 58e2 review 2: the versions of one plan — a held `group_create` and the
 * earlier one it `supersedes` (a follow-up planned it again), and so on
 * down the conversation — each call's id to the others of its versions. A
 * review saves one of them at most, as 56c's `alternativePairs` across runs.
 */
export function supersedeGroups(
  calls: readonly Pick<HeldCall, "id" | "job" | "held">[],
): Map<string, string[]> {
  const byId = new Map(calls.map((call) => [call.id, call]));
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let at = id;
    for (let step = 0; step < calls.length; step++) {
      const up = parent.get(at);
      if (up === undefined || up === at) break;
      at = up;
    }
    return at;
  };
  for (const call of calls) {
    const older = call.held.supersedes;
    if (!older || older.call === call.id) continue;
    const other = byId.get(older.call);
    if (!other || other.job !== older.job) continue;
    const a = find(call.id);
    const b = find(other.id);
    if (a !== b) parent.set(a, b);
  }
  const members = new Map<string, string[]>();
  for (const call of calls) {
    const root = find(call.id);
    members.set(root, [...(members.get(root) ?? []), call.id]);
  }
  const out = new Map<string, string[]>();
  for (const list of members.values()) {
    if (list.length < 2) continue;
    for (const id of list) {
      out.set(
        id,
        list.filter((other) => other !== id),
      );
    }
  }
  return out;
}

/**
 * 57c (Roger's 56 c02): the longest name a new plan is saved under from
 * `/curator`'s name field — the bound the plan's own read puts on a name
 * (`buildPlan`'s `cleanText(…, 80)`); the group form has none of its own.
 */
export const PLAN_NAME_MAX = 80;

/** 57c: the name and slug a held `group_create` was saved under. */
export interface SavedPlan {
  name: string;
  slug: string;
}

/**
 * Where the plan a held shopping add waits for (`afterPlan`) was saved: its
 * `group_create`, or another version of it (a follow-up planned it again)
 * saved in its place. `undefined` while none is.
 */
export function planSavedFor(
  call: Pick<HeldCall, "held">,
  calls: readonly HeldCall[],
  decisions: ReadonlyMap<string, HeldDecision>,
): SavedPlan | undefined {
  const wanted = call.held.afterPlan?.call;
  if (!wanted) return undefined;
  const versions = supersedeGroups(calls).get(wanted) ?? [];
  for (const id of [wanted, ...versions]) {
    const create = calls.find((each) => each.id === id);
    const saved = create && savedPlan(create, decisions.get(id));
    if (saved) return saved;
  }
  return undefined;
}

/**
 * 57c: where an applied held `group_create` landed — its decision's input
 * (a name the person gave, the slug that followed it), else the call's own;
 * the slug its write reported, when it did. `undefined` for anything else.
 */
export function savedPlan(
  call: Pick<HeldCall, "tool" | "input">,
  decision: HeldDecision | undefined,
): SavedPlan | undefined {
  if (call.tool !== "group_create" || decision?.state !== "applied") {
    return undefined;
  }
  const ran = isObject(decision.input) ? decision.input : call.input;
  const group: Record<string, unknown> =
    isObject(ran) && isObject(ran.group) ? ran.group : {};
  const slug = decision.summary?.groups?.[0] ?? str(group.slug);
  const name = str(group.name);
  return name && slug ? { name, slug } : undefined;
}

/** Whether a tool result message is a held write's answer. */
export function isHeldResult(
  message: Pick<AgentToolResultMessage, "held">,
): boolean {
  return message.held !== undefined;
}

/**
 * A list of a held `term_assign` (`add` or `remove`) as a person narrowed it
 * (Db3): only slugs the model asked for, in its order, each once — or why
 * not. A narrowed tag never names a recipe the model did not.
 */
export function narrowedList(
  input: unknown,
  key: "add" | "remove",
  list: unknown,
): { list: string[] } | { problem: string } {
  const asked = strings(isObject(input) ? input[key] : undefined);
  if (!Array.isArray(list) || list.some((slug) => typeof slug !== "string")) {
    return { problem: `${key} is a list of recipe slugs` };
  }
  const wanted = new Set(list as string[]);
  const unknown = [...wanted].filter((slug) => !asked.includes(slug));
  if (unknown.length > 0) {
    return {
      problem: `${key} may only narrow what the curator asked for; ${unknown.join(", ")} ${unknown.length === 1 ? "was" : "were"} not in it`,
    };
  }
  return { list: asked.filter((slug) => wanted.has(slug)) };
}

/** `narrowedList` for `add`. */
export function narrowedAdd(
  input: unknown,
  add: unknown,
): { add: string[] } | { problem: string } {
  const narrowed = narrowedList(input, "add", add);
  return "problem" in narrowed ? narrowed : { add: narrowed.list };
}

/**
 * The note a follow-up's model gets about held calls the person has
 * decided since (Db4): applied, skipped or failed, by phrase — so it does
 * not propose again what was saved, nor assume what was skipped.
 */
export function decisionsNote(
  calls: readonly HeldCall[],
  decisions: ReadonlyMap<string, HeldDecision>,
): string | undefined {
  const lines = calls.flatMap((call) => {
    const decision = decisions.get(call.id);
    if (!decision) return [];
    const phrase = heldPhrase(
      { name: call.tool, input: call.input },
      call.held,
    );
    /* 57c: a new plan the person named before saving says where it went. */
    const saved = savedPlan(call, decision);
    /* A decision records `input` only when it ran with another. */
    const renamed =
      saved && isObject(decision.input)
        ? ` as the plan ${quoted(saved.name, 80)} (slug ${saved.slug})`
        : "";
    const words =
      decision.state === "applied"
        ? decision.auto
          ? `approved by the curator itself (a preferred source, ${decision.auto.site}) and written`
          : `approved and written${renamed}`
        : decision.state === "discarded"
          ? "skipped by the person: not written"
          : decision.state === "expired"
            ? "never reviewed, and its run has been pruned: not written"
            : decision.state === "queued"
              ? "approved and queued for import: not written yet"
              : `approved, but it failed: ${decision.error ?? "an error"}`;
    return [`- ${phrase} (call ${call.id}): ${words}.`];
  });
  const pending = calls.filter((call) => !decisions.has(call.id));
  if (lines.length === 0) return undefined;
  return [
    "Your held writes from earlier in this conversation, as the person has reviewed them:",
    ...lines,
    ...(pending.length
      ? [
          `${plural(pending.length, "held write")} ${pending.length === 1 ? "is" : "are"} still waiting for their review.`,
        ]
      : []),
  ].join("\n");
}

/** The messages of a conversation that held writes answered. */
export function heldMessages(
  messages: readonly AgentMessage[],
): AgentToolResultMessage[] {
  return messages.filter(
    (message): message is AgentToolResultMessage =>
      message.role === "tool" && message.held !== undefined,
  );
}
