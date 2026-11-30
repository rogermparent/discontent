/**
 * 53b (w02, D4): imports from the preferred sources, approved by the
 * curator itself — the one exception Roger made (2026-11-30) to "every
 * model-made change is approved by a person". At the end of an online run
 * whose writes are held, each held `recipe_import` that
 *
 * - is this run's own call, a `recipe_import`, still undecided;
 * - the model picked with a reason (the online plan's pick step: Db1 — a
 *   page the plan backfilled, or took because no pick was needed, is not
 *   "picked");
 * - comes from a site in Settings › Preferred sources (the call's URL and
 *   the dry run's, cut to their registrable domain as the setting is);
 * - passed "already have" again, now: no recipe of yours has its source
 *   page, and no name of yours is close to its name;
 * - would write one recipe at a free address (no `conflict`, not a page of
 *   several recipes);
 *
 * is applied through the review's own write path (`runHeldCall`, one
 * commit per import as a Save makes) and recorded as the curator's
 * decision (`auto`), with its commit for Undo in Git. A failed import
 * leaves the call held, its error said in the outcome and the step log.
 * Everything else stays held for a person. Never for another tool, the open
 * loop, a follow-up, or a run that does not hold (the CLI writes as it
 * goes): only the online plan calls this, and only when `job.ts` hands it
 * (a held online run, the setting on).
 *
 * Each decision is a step of the run's log, `agent.autoapprove`.
 */
import { registrableDomain } from "recipe-website-common/util/roundupPage";
import { sourceUrlKey } from "recipe-website-common/util/roundupPage";
import type { CurationContext } from "../curation/context";
import { gitLog } from "../curation/git";
import { existingBySource } from "../curation/importList";
import { readAllRecipeRows } from "../curation/recipes";
import type { JobContext } from "../jobs/context";
import {
  heldCalls,
  type HeldAutoApproval,
  type HeldCall,
  type HeldDecision,
} from "./held";
import type { OnlineOutcome } from "./intents/online";
import { closeTo, type NamedRecipe } from "./intents/text";
import { heldCallTools, runHeldCall } from "./review";
import { readDecisions, recordDecisions, withReviewLock } from "./reviewStore";
import { readTranscriptText, transcriptRecords } from "./transcript";

/** One proposed import the curator tried to approve itself (the outcome's). */
export interface OnlineAutoImport {
  /** The held call. */
  call: string;
  url: string;
  /** The preferred source it came from. */
  site: string;
  /** `applied`: imported, marked as the curator's; `failed`: still held. */
  state: "applied" | "failed";
  slug?: string;
  /** The commit it wrote (applied). */
  commit?: string;
  /** The slug it was held at, taken by the time it was applied (53b). */
  renamedFrom?: string;
  /** Why it failed, in the tool's words (it stays held for a person). */
  error?: string;
}

/** A proposed import of the online plan, as the outcome lists it. */
export type ProposedImport = OnlineOutcome["proposed"][number];

/**
 * The preferred source `url` is on, or `undefined`: its host (without
 * `www.`) or its registrable domain — what the setting keeps — among
 * `sites`.
 */
export function preferredSiteOf(
  url: string | undefined,
  sites: readonly string[],
): string | undefined {
  if (!url || !URL.canParse(url) || sites.length === 0) return undefined;
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return undefined;
  }
  const host = parsed.host.toLowerCase().replace(/^www\./, "");
  if (sites.includes(host)) return host;
  const domain = registrableDomain(parsed.hostname.toLowerCase());
  return domain && sites.includes(domain) ? domain : undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * Whether the curator may approve this held import itself (the rules
 * above), or why it stays held. Pure: what you have is handed in.
 */
export function autoApprovalCheck({
  item,
  call,
  decided,
  sites,
  existing,
  bank,
}: {
  item: ProposedImport;
  call: HeldCall | undefined;
  /** It already has a decision. */
  decided: boolean;
  sites: readonly string[];
  /** Your recipes by source key (`existingBySource`), or `undefined` when unknown. */
  existing: ReadonlyMap<string, string> | undefined;
  bank: readonly NamedRecipe[];
}): { site: string } | { problem: string } {
  if (!call) return { problem: "no held call of this run" };
  if (call.tool !== "recipe_import") {
    return { problem: `${call.tool} is never approved by the curator` };
  }
  if (decided) return { problem: "already decided" };
  if (!item.why) {
    return { problem: "the model did not pick it with a reason" };
  }
  const input = call.input as { url?: unknown } | undefined;
  const asked = str(input?.url);
  const site = preferredSiteOf(asked, sites);
  if (!site) return { problem: "not from a preferred source" };
  /* The dry run's page, when it says one, must be that source too. */
  if (call.held.url && preferredSiteOf(call.held.url, sites) !== site) {
    return { problem: "its page is not on the preferred source" };
  }
  if (call.held.conflict) {
    return { problem: "a recipe already has that address" };
  }
  if ((call.held.recipes?.length ?? 0) > 1) {
    return { problem: "the page holds several recipes" };
  }
  if (!existing) {
    return { problem: "what you have could not be checked" };
  }
  for (const url of [asked, call.held.url]) {
    const key = url ? sourceUrlKey(url) : undefined;
    const had = key ? existing.get(key) : undefined;
    if (had) return { problem: `you have its page as ${had}` };
  }
  const name = call.held.name ?? item.name;
  const like = closeTo(name, bank);
  if (like) return { problem: `its name is close to your ${like.name}` };
  return { site };
}

/** The commit the newest change to recipe `slug` is in, if it can be read. */
async function recipeCommit(
  ctx: CurationContext,
  slug: string | undefined,
): Promise<string | undefined> {
  if (!slug) return undefined;
  try {
    const log = await gitLog(ctx, { type: "recipe", slug, limit: 1 });
    return log.commits[0]?.hash;
  } catch {
    /* Not a repository (a test's directory), or no history: no Undo link. */
    return undefined;
  }
}

/**
 * Approve the eligible held imports of online run `jobId` (see the module
 * comment), in the plan's order. Answers what it tried; what it did not
 * try stays held, with the reason in the step log.
 */
export async function autoApproveImports({
  ctx,
  dir,
  jobId,
  job,
  sites,
  proposed,
  testing,
}: {
  ctx: CurationContext;
  dir: string;
  jobId: string | undefined;
  job: JobContext;
  sites: readonly string[];
  proposed: readonly ProposedImport[];
  /** The run's fixture hosts (the harness and the tests only, Ee6). */
  testing?: { allowHosts: readonly string[] };
}): Promise<OnlineAutoImport[]> {
  if (!jobId || proposed.length === 0 || sites.length === 0) return [];
  const text = await readTranscriptText(dir, jobId);
  if (!text) return [];
  const calls = heldCalls(transcriptRecords(text)).filter(
    (call) => call.job === jobId,
  );
  const byId = new Map(calls.map((call) => [call.id, call]));
  const out: OnlineAutoImport[] = [];
  /* One decision at a time, as a Save (48b): the same in-process lock. */
  await withReviewLock("curator-review", async () => {
    const decisions = await readDecisions(dir, calls);
    const urls = proposed.flatMap((item) => {
      const call = item.call ? byId.get(item.call) : undefined;
      return [item.url, ...(call?.held.url ? [call.held.url] : [])];
    });
    const { found, warnings } = await existingBySource(ctx, urls);
    const existing = warnings.length > 0 ? undefined : found;
    const bank: NamedRecipe[] = (await readAllRecipeRows(ctx)).map((row) => ({
      slug: row.slug,
      name: row.name,
    }));
    const tools = heldCallTools(ctx, testing);
    for (const item of proposed) {
      if (job.signal?.aborted) break;
      const call = item.call ? byId.get(item.call) : undefined;
      const check = autoApprovalCheck({
        item,
        call,
        decided: call ? decisions.has(call.id) : false,
        sites,
        existing,
        bank,
      });
      if ("problem" in check || !call) {
        job.log.info(
          "agent.autoapprove",
          `held for you: ${item.name} (${"problem" in check ? check.problem : "no call"})`,
          { url: item.url, ...(item.call ? { call: item.call } : {}) },
        );
        continue;
      }
      const auto: HeldAutoApproval = {
        by: "curator",
        rule: "preferred-source",
        site: check.site,
      };
      const done = await job.log.step(
        "agent.autoapprove",
        { call: call.id, url: item.url, site: check.site },
        async (step) => {
          const ran = await runHeldCall(call, call.input, {
            tools,
            job,
            ctx,
          });
          if (!ran.ok) {
            step.fail(ran.error.slice(0, 200));
            return { ok: false as const, error: ran.error };
          }
          const slug = ran.summary?.recipes?.[0]?.slug ?? call.held.slug;
          const commit = await recipeCommit(ctx, slug);
          const decision: HeldDecision = {
            state: "applied",
            at: Date.now(),
            auto,
            ...(commit ? { commit } : {}),
            ...(ran.summary ? { summary: ran.summary } : {}),
            ...(ran.input !== call.input ? { input: ran.input } : {}),
            ...(ran.renamedFrom ? { renamedFrom: ran.renamedFrom } : {}),
          };
          await recordDecisions(dir, call.job, { [call.id]: decision });
          step.set({
            ...(slug ? { slug } : {}),
            ...(commit ? { commit } : {}),
          });
          return {
            ok: true as const,
            slug,
            commit,
            renamedFrom: ran.renamedFrom,
          };
        },
      );
      if (done.ok) {
        /* Its name is yours now: a later pick close to it stays held. */
        bank.push({
          slug: done.slug ?? item.url,
          name: call.held.name ?? item.name,
        });
        out.push({
          call: call.id,
          url: item.url,
          site: check.site,
          state: "applied",
          ...(done.slug ? { slug: done.slug } : {}),
          ...(done.commit ? { commit: done.commit } : {}),
          ...(done.renamedFrom ? { renamedFrom: done.renamedFrom } : {}),
        });
      } else {
        job.log.warn(
          "agent.autoapprove",
          `${item.name} would not import, so it waits for you: ${done.error}`,
          { call: call.id, url: item.url },
        );
        out.push({
          call: call.id,
          url: item.url,
          site: check.site,
          state: "failed",
          ...(call.held.slug ? { slug: call.held.slug } : {}),
          error: done.error,
        });
      }
    }
  });
  return out;
}
