/**
 * What "them" is, in "put them on my list" (`listRef.ts`): the plan or the
 * recipes the ask just before it gave — an earlier part of the same ask
 * (`outcomeThings`), or the conversation a follow-up continues
 * (`thingsBefore`, read from the job store). Read from what each run held and
 * what the person decided since, never from the answer's words.
 */
import { readJobMeta, type JobMeta } from "../../jobs/store";
import {
  heldCalls,
  savedPlan,
  type HeldCall,
  type HeldDecision,
} from "../held";
import { readDecisions } from "../reviewStore";
import { readTranscriptText, transcriptRecords } from "../transcript";
import type { IntentOutcome } from "./index";
import { resultOf, specOf } from "./onlineFollow";

export interface NamedThing {
  slug: string;
  name: string;
}

/** What the ask before gave, as the shopping list can take it. */
export interface ThingsBefore {
  /** A plan, saved. */
  plan?: NamedThing;
  /** A plan still held: its `group_create`. */
  pending?: NamedThing & { call: string };
  /** A plan with two choices still open (Replace, or a new one). */
  undecided?: string;
  /** Recipes, each yours. */
  recipes?: NamedThing[];
  /** Picks from the web not imported (yet), by name. */
  notYours?: string[];
}

/** A held call as `outcomeThings` reads it. */
export type HeldBefore = Pick<HeldCall, "id" | "tool" | "input" | "held">;

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

const groupOf = (input: unknown): Record<string, unknown> =>
  isObject(input) && isObject(input.group) ? input.group : {};

function unique(things: readonly NamedThing[]): NamedThing[] {
  return [...new Map(things.map((thing) => [thing.slug, thing])).values()];
}

/**
 * What `outcome` gave, or `undefined` when it gave nothing a list can take
 * (a homepage change, an answer that found nothing). `calls` are the held
 * calls of the runs so far, `decisions` what was decided of them; a run that
 * writes as it goes holds none, and what it proposed is there already.
 */
export function outcomeThings(
  outcome: IntentOutcome,
  calls: readonly HeldBefore[],
  decisions: ReadonlyMap<string, HeldDecision>,
  { hold }: { hold: boolean },
): ThingsBefore | undefined {
  if (outcome.kind === "parts") {
    for (const part of [...outcome.parts].reverse()) {
      const own = calls.filter((call) => part.calls.includes(call.id));
      const things = outcomeThings(part.outcome, own, decisions, { hold });
      if (things) return things;
    }
    return undefined;
  }
  /* A change (a dish taken off a plan, a list ticked) gives nothing: "it"
   * may be the dish as well as the plan. */
  if ("changes" in outcome) return undefined;
  if (outcome.kind === "plan") {
    if (outcome.items.length === 0) return undefined;
    const replaced = outcome.replaces;
    if (replaced) {
      const { call, createCall } = replaced;
      const create = calls.find((each) => each.id === createCall);
      const saved = create && savedPlan(create, decisions.get(create.id));
      if (saved) return { plan: { slug: saved.slug, name: saved.name } };
      const open = [call, createCall].some((id) => id && !decisions.has(id));
      if (open) return { undecided: replaced.name };
      return { plan: { slug: replaced.slug, name: replaced.name } };
    }
    const create = calls.findLast(
      (call) =>
        call.tool === "group_create" &&
        groupOf(call.input).slug === outcome.slug,
    );
    if (create) {
      const decision = decisions.get(create.id);
      const saved = savedPlan(create, decision);
      if (saved) return { plan: { slug: saved.slug, name: saved.name } };
      if (!decision) {
        return {
          pending: { slug: outcome.slug, name: outcome.name, call: create.id },
        };
      }
    } else if (!hold && outcome.proposed) {
      return { plan: { slug: outcome.slug, name: outcome.name } };
    }
    /* Skipped, or never held: its dishes are recipes of yours all the same. */
    return {
      recipes: unique(
        outcome.items.map((item) => ({
          slug: item.slug,
          name: item.name ?? item.slug,
        })),
      ),
    };
  }
  if (outcome.kind === "mine") {
    const slugs = outcome.fit.length > 0 ? outcome.fit : outcome.maybe;
    if (slugs.length === 0) return undefined;
    return {
      recipes: unique(
        slugs.map((slug) => ({
          slug,
          name: outcome.reasons?.[slug]?.name ?? slug,
        })),
      ),
    };
  }
  if (outcome.kind === "ready") {
    if (outcome.recipes.length === 0) return undefined;
    return {
      recipes: unique(
        outcome.recipes.map(({ slug, name }) => ({ slug, name })),
      ),
    };
  }
  if (outcome.kind === "compare") return undefined;
  if (outcome.proposed.length === 0) return undefined;
  const recipes: NamedThing[] = [];
  const notYours: string[] = [];
  for (const pick of outcome.proposed) {
    const call = calls.find(
      (each) =>
        each.tool === "recipe_import" &&
        isObject(each.input) &&
        each.input.url === pick.url,
    );
    const decision = call && decisions.get(call.id);
    /* The curator's own approval, in the run itself. */
    const auto = outcome.auto?.find(
      (each) => each.url === pick.url && each.state === "applied",
    );
    const slug =
      decision?.state === "applied"
        ? (decision.summary?.recipes?.[0]?.slug ?? pick.slug)
        : (auto?.slug ?? (hold ? undefined : pick.slug));
    if (slug) recipes.push({ slug, name: pick.name });
    else if (decision?.state !== "discarded") notYours.push(pick.name);
  }
  return {
    ...(recipes.length > 0 ? { recipes: unique(recipes) } : {}),
    ...(notYours.length > 0 ? { notYours } : {}),
  };
}

/** How far up a conversation `thingsBefore` walks. */
const CHAIN_MAX = 50;

/**
 * What the conversation run `runId` belongs to gave last: walking up from
 * it, the first run whose outcome gave something.
 */
export async function thingsBefore(
  dir: string,
  runId: string,
): Promise<ThingsBefore | undefined> {
  const text = await readTranscriptText(dir, runId).catch(() => undefined);
  const calls = text ? heldCalls(transcriptRecords(text)) : [];
  const decisions =
    calls.length > 0
      ? await readDecisions(dir, calls).catch(
          () => new Map<string, HeldDecision>(),
        )
      : new Map<string, HeldDecision>();
  const seen = new Set<string>();
  let id: string | undefined = runId;
  while (id && !seen.has(id) && seen.size < CHAIN_MAX) {
    seen.add(id);
    const meta: JobMeta | undefined = await readJobMeta(dir, id).catch(
      () => undefined,
    );
    if (!meta || meta.kind !== "agent") return undefined;
    const { outcome } = resultOf(meta);
    if (outcome) {
      const own = calls.filter((call) => call.job === meta.id);
      const things = outcomeThings(
        outcome as unknown as IntentOutcome,
        own,
        decisions,
        { hold: (meta.spec as { hold?: unknown } | undefined)?.hold === true },
      );
      if (things) return things;
    }
    id = specOf(meta).continues;
  }
  return undefined;
}
