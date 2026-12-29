/**
 * 53b (w02, D4): imports from the preferred sources, approved by the
 * curator itself — the one exception Roger made (2026-11-30) to "every
 * model-made change is approved by a person". At the end of an online run
 * whose writes are held, each held `recipe_import` that
 *
 * - is this run's own call, a `recipe_import`, still undecided;
 * - the model picked with a reason (the online plan's pick step: Db1 — a
 *   page the plan backfilled is not "picked"), or — 65a, Roger's x02 — no
 *   choosing was needed (no more pages fit than were asked for) and the
 *   judge checked it and found it meeting every constraint of the ask
 *   (`fits`). A page no judge saw (no constraints to check it against, the
 *   backfill, a stand-in) still waits;
 * - comes from a site in Settings › Preferred sources — the call's URL and
 *   where its page landed after redirects when it was read (`finalUrl`),
 *   cut to their registrable domain as the setting is — and is no video;
 * - is no page another held import of the conversation still offers,
 *   undecided (57b, Db9: an earlier ask's card, by `shownKey`);
 * - passed "already have" again, now: no recipe of yours has its source
 *   page, and no name of yours is close to its name;
 * - would write one recipe at a free address (no `conflict`, not a page of
 *   several recipes, no linked recipe it would import too) — 54a: a slug
 *   another recipe or an earlier pick holds stays held for the person's
 *   "Import as …", unless "Rename taken slugs automatically" is on;
 *
 * is applied through the review's own write path (`runHeldCall`, one
 * commit per import as a Save makes) and recorded as the curator's
 * decision (`auto`), with its commit for Undo in Git. The write runs under
 * the curator's own context (`curatorContext`): the commit names the
 * curator (author and subject), and the importer refuses the page if it
 * now lands off that source. A failed import leaves the call held, its
 * error said in the outcome and the step log.
 * Everything else stays held for a person. Never for another tool, the open
 * loop, a loop follow-up, or a run that does not hold (the CLI writes as it
 * goes): only the online plan calls this, and only when `job.ts` hands it
 * (a held plan run, the setting on) — a first search, 57d's follow-up that
 * searches again, and (57b, Db1) an online part of an ask of several lines
 * or a compound ask, at the end of that part and with that part's own
 * picks alone (`IntentRun.autoApprove`), so every other part's calls stay
 * held.
 *
 * Each decision is a step of the run's log, `agent.autoapprove`.
 */
import { registrableDomain } from "recipe-website-common/util/roundupPage";
import { sourceUrlKey } from "recipe-website-common/util/roundupPage";
import { shownKey } from "recipe-website-common/util/sourceUrlKey";
import { isVideoUrl } from "recipe-website-common/util/videoUrl";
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
import { heldCallTools, placedImportInput, runHeldCall } from "./review";
import { readDecisions, recordDecisions, withReviewLock } from "./reviewStore";
import { noteTrackRecord } from "./trackRecord";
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

function hostName(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url.slice(0, 60);
  }
}

/** The author name of a commit the curator approved itself (53b review). */
export const CURATOR_AUTHOR_NAME = "Recipe curator";

/** What the commit subject of such an import says, after its own note. */
export function curatorCommitNote(site: string): string {
  return `approved by the curator: preferred source ${site}`;
}

/**
 * The context the curator's own approval of an import from `site` writes
 * with (53b review): the commit's author is the curator — the person's
 * email kept, since the run was theirs — its subject says who approved it,
 * and the importer refuses a page (the recipe's, or one it links to) that
 * lands off `site` now, before anything is written.
 */
export function curatorContext(
  ctx: CurationContext,
  site: string,
  sites: readonly string[],
): CurationContext {
  return {
    ...ctx,
    ...(ctx.author
      ? { author: { name: CURATOR_AUTHOR_NAME, email: ctx.author.email } }
      : {}),
    commitNote: curatorCommitNote(site),
    pageCheck: (finalUrl) =>
      preferredSiteOf(finalUrl, sites) === site
        ? undefined
        : `${finalUrl} is not on ${site}, the preferred source the curator may import from: it waits for you.`,
  };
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
  waiting,
}: {
  item: ProposedImport;
  call: HeldCall | undefined;
  /** It already has a decision. */
  decided: boolean;
  /**
   * 57b (Db9): the pages (`shownKey`) another held `recipe_import` of the
   * conversation still offers, undecided — an earlier ask's card.
   */
  waiting?: ReadonlySet<string>;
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
  if (!item.why && !item.fits) {
    return {
      problem:
        "the model did not pick it with a reason, nor judge it to meet everything asked",
    };
  }
  const input = call.input as { url?: unknown } | undefined;
  const asked = str(input?.url);
  if (!asked || asked !== item.url) {
    return { problem: "the held call is not for this page" };
  }
  if (isVideoUrl(asked)) {
    return { problem: "a video is never approved by the curator" };
  }
  const site = preferredSiteOf(asked, sites);
  if (!site) return { problem: "not from a preferred source" };
  /* Where the page landed when it was read (53b review: a redirect off
   * the site — a moved page, a short link, an open redirect). */
  if (!item.finalUrl) {
    return { problem: "where its page lands is not known" };
  }
  if (preferredSiteOf(item.finalUrl, sites) !== site) {
    return {
      problem: `its page lands on ${hostName(item.finalUrl)}, not ${site}`,
    };
  }
  /* 57b (Db9): a card of this conversation still offers the page: the
   * person decides it there, never the curator here (a second import, or
   * that card's Import failing on the slug). */
  if (
    waiting &&
    [asked, item.finalUrl].some((url) => url && waiting.has(shownKey(url)))
  ) {
    return {
      problem:
        "the same page waits for you on another card of this conversation",
    };
  }
  if (call.held.conflict) {
    return { problem: "a recipe already has that address" };
  }
  /* 54a: held under its own slug, which another recipe or an earlier pick
   * holds: "Import as <slug>-<site>" is the person's choice, never the
   * curator's. (Renamed at hold, by the advanced setting, it is not.) */
  if (item.takenBy && !item.renamedFrom) {
    return {
      problem: `its slug${item.slug ? ` “${item.slug}”` : ""} is taken by ${item.takenBy.pick ? "" : "your "}${item.takenBy.name}${item.takenBy.pick ? ", another pick of this run" : ""}`,
    };
  }
  if ((call.held.recipes?.length ?? 0) > 1) {
    return { problem: "the page holds several recipes" };
  }
  if ((item.linksToImport ?? 0) > 0) {
    return {
      problem: `its page links ${item.linksToImport} more recipe${item.linksToImport === 1 ? "" : "s"} it would import`,
    };
  }
  if (!existing) {
    return { problem: "what you have could not be checked" };
  }
  for (const url of [asked, item.finalUrl]) {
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
 *
 * One import at a time under the review's in-process lock, taken for that
 * import only (53b review): its decision is read, what you have checked
 * again, the import run and the decision recorded, then the lock is let go,
 * so a Save of another run never waits behind every import of this one.
 */
export async function autoApproveImports({
  ctx,
  dir,
  jobId,
  job,
  sites,
  proposed,
  testing,
  renameTaken = false,
}: {
  ctx: CurationContext;
  dir: string;
  jobId: string | undefined;
  job: JobContext;
  sites: readonly string[];
  proposed: readonly ProposedImport[];
  /** The run's fixture hosts (the harness and the tests only, Ee6). */
  testing?: { allowHosts: readonly string[] };
  /**
   * 54a: Settings' "Rename taken slugs automatically": a slug taken since
   * the hold is saved at `<slug>-<site>` (53b's Db13). Off (the default):
   * such an import stays held for the person's "Import as …".
   */
  renameTaken?: boolean;
}): Promise<OnlineAutoImport[]> {
  if (!jobId || proposed.length === 0 || sites.length === 0) return [];
  const text = await readTranscriptText(dir, jobId);
  if (!text) return [];
  const all = heldCalls(transcriptRecords(text));
  const calls = all.filter((call) => call.job === jobId);
  /* 57b (Db9): every held import of the conversation, the earlier runs'
   * too (a follow-up's transcript holds them): one still undecided keeps
   * its page from the curator. */
  const imports = all.filter((call) => call.tool === "recipe_import");
  const byId = new Map(calls.map((call) => [call.id, call]));
  const out: OnlineAutoImport[] = [];
  /* What this step imported: yours now, whatever the index says yet. */
  const imported: NamedRecipe[] = [];
  for (const item of proposed) {
    if (job.signal?.aborted) break;
    const call = item.call ? byId.get(item.call) : undefined;
    const held = (problem: string) =>
      job.log.info(
        "agent.autoapprove",
        `held for you: ${item.name} (${problem})`,
        { url: item.url, ...(item.call ? { call: item.call } : {}) },
      );
    if (!call) {
      held("no held call of this run");
      continue;
    }
    await withReviewLock("curator-review", async () => {
      const others = imports.filter(
        (other) => other.id !== call.id || other.job !== call.job,
      );
      const decisions = await readDecisions(dir, [call]);
      /* Each read by its own run's review file, apart from this call's. */
      const decided = await readDecisions(dir, others);
      const waiting = new Set(
        others
          .filter((other) => !decided.has(other.id))
          .flatMap((other) => {
            const input = other.input as { url?: unknown } | undefined;
            return [str(input?.url), other.held.url]
              .filter((url): url is string => typeof url === "string")
              .map((url) => shownKey(url));
          }),
      );
      const urls = [item.url, ...(item.finalUrl ? [item.finalUrl] : [])];
      const { found, warnings } = await existingBySource(ctx, urls);
      const bank: NamedRecipe[] = [
        ...(await readAllRecipeRows(ctx)).map((row) => ({
          slug: row.slug,
          name: row.name,
        })),
        ...imported,
      ];
      const check = autoApprovalCheck({
        item,
        call,
        decided: decisions.has(call.id),
        sites,
        existing: warnings.length > 0 ? undefined : found,
        bank,
        waiting,
      });
      if ("problem" in check) {
        held(check.problem);
        return;
      }
      if (!renameTaken) {
        /* 54a: taken since the hold — say, by an import of this step. */
        const placed = await placedImportInput(ctx, call, call.input);
        if (placed.taken) {
          held(
            `its slug “${placed.taken.slug}” is taken by your ${placed.taken.name}`,
          );
          return;
        }
      }
      const auto: HeldAutoApproval = {
        by: "curator",
        rule: "preferred-source",
        site: check.site,
      };
      /* The curator's own context: its name on the commit, and the page
       * refused if it lands off this source now. */
      const writer = curatorContext(ctx, check.site, sites);
      const done = await job.log.step(
        "agent.autoapprove",
        { call: call.id, url: item.url, site: check.site },
        async (step) => {
          const ran = await runHeldCall(call, call.input, {
            tools: heldCallTools(writer, testing),
            job,
            ctx: writer,
            place: renameTaken,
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
          await noteTrackRecord(dir, [call]);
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
        imported.push({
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
    });
  }
  return out;
}
