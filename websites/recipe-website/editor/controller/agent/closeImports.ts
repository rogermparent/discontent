/**
 * "Import it anyway" in one click (Roger, 2026-12-30): a page an online run
 * set aside as close to one of yours is not a held call — the run never
 * counted it — but the person may want it all the same. This module gives
 * each such page a call of its own, so the review queues it, follows its job
 * and records how it ended exactly as it does a held Import (`review.ts`),
 * and works out where it would be saved:
 *
 * - `named`: under its name with the site's on the end, "Shrimp Scampi
 *   (Serious Eats)" — and "… (Serious Eats) 2" when you have that too — at
 *   the page address that name makes;
 * - `plain`: under the page's own name, at the address the card's name makes,
 *   or e06's `<slug>-<site>` when a recipe holds that one.
 *
 * Both are free addresses, read again at the click, so an import made here
 * never lands on a recipe you have. A page that is already one of your
 * recipes is said (`existing`), never imported twice.
 *
 * The decision is kept with the others, in the review file of the run that
 * set the page aside, under `closeCallId`.
 */
import { createHash } from "node:crypto";
import { proposeSlug } from "@discontent/cms/util/proposeSlug";
import { fold } from "recipe-website-common/util/fold";
import { hostnameLabel } from "recipe-website-common/util/hostnameLabel";
import { siteLabel } from "recipe-website-common/util/siteNames";
import {
  shownKey,
  sourceUrlKey,
} from "recipe-website-common/util/sourceUrlKey";
import type { CurationContext } from "../curation/context";
import { existingBySource } from "../curation/importList";
import { placeLinkedSlug, type TakenBy } from "../curation/linkedImport";
import { readAllRecipeRows, slugHolder } from "../curation/recipes";
import { readJobMeta, type JobMeta } from "../jobs/store";
import type { HeldCall, HeldDecision } from "./held";
import type { IntentOutcome } from "./intents";
import type { OnlineOutcome } from "./intents/online";
import { readReviewFile } from "./reviewStore";
import type { TranscriptRecord } from "./transcript";

type ClosePage = OnlineOutcome["close"][number];

/** A set-aside page as a call the review can queue. */
export interface CloseCall extends HeldCall {
  page: ClosePage;
}

/** Where a set-aside page would be saved. */
export interface ClosePlace {
  name: string;
  slug: string;
}

/** What one click would do with a set-aside page, as the content is now. */
export interface CloseOffer {
  /** The site's name, as it goes on the end ("Serious Eats", "x.com"). */
  site: string;
  /** With the site's name on the end. */
  named: ClosePlace;
  /** Under the page's own name. */
  plain: ClosePlace & {
    /** The address its name makes, and the recipe of yours that holds it. */
    taken?: TakenBy;
  };
  /**
   * It would share its name or its address with a recipe of yours: the
   * site's name is added unless the person says not to.
   */
  clash: boolean;
}

const ID_PREFIX = "close:";

/** The id a set-aside page's decision is kept under: one per page. */
export function closeCallId(url: string): string {
  return `${ID_PREFIX}${createHash("sha256").update(shownKey(url)).digest("hex").slice(0, 20)}`;
}

/** Whether a decision names a set-aside page, not a held call. */
export function isCloseCallId(id: string): boolean {
  return id.startsWith(ID_PREFIX);
}

function closePagesOf(outcome: IntentOutcome | undefined): ClosePage[] {
  if (!outcome) return [];
  if (outcome.kind === "parts") {
    return outcome.parts.flatMap((part) => closePagesOf(part.outcome));
  }
  return outcome.kind === "online" && "close" in outcome
    ? (outcome.close ?? [])
    : [];
}

/**
 * The pages a conversation's runs set aside, one call each, with what was
 * decided of them. A page several runs set aside is one call: the run it was
 * decided in, else the newest.
 */
export async function closeCalls(
  dir: string,
  records: readonly TranscriptRecord[],
  jobs?: readonly JobMeta[],
): Promise<{ calls: CloseCall[]; decisions: Map<string, HeldDecision> }> {
  const calls = new Map<string, CloseCall>();
  const decisions = new Map<string, HeldDecision>();
  const ids = [...new Set(records.map((record) => record.job))];
  for (const id of ids) {
    const meta =
      jobs?.find((job) => job.id === id) ??
      (await readJobMeta(dir, id).catch(() => undefined));
    const result = meta?.result as { outcome?: IntentOutcome } | undefined;
    const pages = closePagesOf(result?.outcome);
    if (!meta || pages.length === 0) continue;
    const decided = (await readReviewFile(dir, id)).calls;
    for (const page of pages) {
      const call = closeCallId(page.url);
      const decision = decided[call];
      if (!decision && decisions.has(call)) continue;
      if (decision) decisions.set(call, decision);
      calls.set(call, {
        id: call,
        job: id,
        tool: "recipe_import",
        input: { url: page.url },
        held: {
          url: page.url,
          name: page.name,
          ...(proposeSlug(page.name) ? { slug: proposeSlug(page.name) } : {}),
        },
        t: new Date(meta.endedAt ?? meta.queuedAt).toISOString(),
        page,
      });
    }
  }
  return { calls: [...calls.values()], decisions };
}

/** How many numbered names are tried before the last one is left to fail. */
const NAMED_TRIES = 20;

/**
 * What one click would do with each of `calls`, by call id. `reserved` holds
 * the addresses imports still on their way will take.
 */
export async function closeOffers(
  ctx: CurationContext,
  calls: readonly CloseCall[],
  reserved: ReadonlyMap<string, { name: string }> = new Map(),
): Promise<
  Map<string, CloseOffer | { existing: { slug: string; name: string } }>
> {
  const out = new Map<
    string,
    CloseOffer | { existing: { slug: string; name: string } }
  >();
  if (calls.length === 0) return out;
  const rows = await readAllRecipeRows(ctx).catch(() => []);
  const { found } = await existingBySource(
    ctx,
    calls.map((call) => call.page.url),
  ).catch(() => ({ found: new Map<string, string>() }));
  const nameAt = (slug: string) =>
    rows.find((row) => row.slug === slug)?.name || slug;
  for (const { id, page } of calls) {
    const { url } = page;
    const mine = found.get(sourceUrlKey(url) ?? "");
    if (mine) {
      out.set(id, { existing: { slug: mine, name: nameAt(mine) } });
      continue;
    }
    const wanted = proposeSlug(page.name);
    const placed = await placeLinkedSlug(
      ctx,
      wanted,
      url,
      reserved,
      page.name,
    ).catch(() => undefined);
    if (placed && "existing" in placed) {
      const { slug, recipe } = placed.existing;
      out.set(id, { existing: { slug, name: recipe.name || slug } });
      continue;
    }
    const site = siteName(url, rows);
    const named = await namedPlace(ctx, page.name, site, reserved);
    const plain =
      placed && "slug" in placed
        ? {
            name: page.name,
            slug: placed.slug,
            ...(placed.taken ? { taken: placed.taken } : {}),
          }
        : /* Every address its own name makes is taken. */
          named;
    out.set(id, {
      site,
      named,
      plain,
      clash:
        plain === named ||
        plain.slug !== wanted ||
        fold(page.name.trim()) === fold(page.like.name.trim()),
    });
  }
  return out;
}

/**
 * A page's site in words: as most of your recipes from it say, else its
 * known name, else its address ("example.com") — a page always has one.
 */
function siteName(
  url: string,
  rows: readonly { sourceHost?: string; sourceName?: string }[],
): string {
  const host = hostnameLabel(url);
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!host || row.sourceHost !== host || !row.sourceName) continue;
    counts.set(row.sourceName, (counts.get(row.sourceName) ?? 0) + 1);
  }
  const [most] = [...counts].sort((a, b) => b[1] - a[1]);
  return most?.[0] ?? siteLabel(url) ?? url;
}

/** The page's name with its site's on the end, numbered past what is taken. */
async function namedPlace(
  ctx: CurationContext,
  name: string,
  site: string,
  reserved: ReadonlyMap<string, unknown>,
): Promise<ClosePlace> {
  const base = `${name.trim()} (${site})`;
  let place = { name: base, slug: proposeSlug(base) };
  for (let n = 2; n <= NAMED_TRIES; n++) {
    if (!reserved.has(place.slug) && !(await slugHolder(ctx, place.slug))) {
      break;
    }
    const next = `${base} ${n}`;
    place = { name: next, slug: proposeSlug(next) };
  }
  return place;
}
