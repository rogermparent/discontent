"use client";

import { TagName } from "recipe-website-common/context/TagLabelsContext";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { cn } from "@discontent/component-library/lib/utils";
import { missedParts } from "recipe-editor/controller/agent/changes";
import { siteOf } from "recipe-editor/controller/agent/conversation";
import {
  AUTO_APPROVED_WORDS,
  chosenWords,
  takenWords,
} from "recipe-editor/controller/agent/held";
import type {
  CuratorReview,
  CuratorReviewCall,
  CuratorReviewRecipe,
} from "recipe-editor/controller/agent/review";
import { detailText } from "./links";
import { curatorDecided } from "@/pwa/waitingCount";
import { refreshContent } from "recipe-website-common/context/contentFreshness";
import { ReviewThumb } from "./RunParts";

/**
 * 62k: how far a call has gone within one decision — an answer never shows
 * one go back. A queued Import ends applied or failed.
 */
const STATE_STAGE: Record<CuratorReviewCall["state"], number> = {
  pending: 0,
  queued: 1,
  failed: 2,
  applied: 2,
  discarded: 2,
  expired: 2,
};

/**
 * Whether `next` may replace `old` on the page. 62k (review finding 4): a
 * decision made later wins (a Retry's queued over the failure it retries),
 * and an older one never shows over a newer (a read sent before the Retry,
 * answered after it); within one decision, only forward.
 */
function movesOn(old: CuratorReviewCall, next: CuratorReviewCall): boolean {
  if (
    old.decidedAt !== undefined &&
    next.decidedAt !== undefined &&
    old.decidedAt !== next.decidedAt
  ) {
    return next.decidedAt > old.decidedAt;
  }
  return STATE_STAGE[next.state] >= STATE_STAGE[old.state];
}

/**
 * A review answer laid over the one shown (51d review 2): a decision is
 * final (Dd6), so a later answer that still says pending — a read or a Save
 * that left before another landed — never moves a decided call back. 62k:
 * nor one that says queued, a call shown landed (applied) or skipped, nor
 * an older decision over a newer one (`movesOn`).
 */
export function keepDecided(
  before: CuratorReview | undefined,
  next: CuratorReview,
): CuratorReview {
  if (!before) return next;
  const was = new Map(before.calls.map((call) => [call.id, call]));
  let kept = false;
  const calls = next.calls.map((call) => {
    const old = was.get(call.id);
    if (!old || movesOn(old, call)) {
      return call;
    }
    kept = true;
    return old;
  });
  /* The set-aside pages' imports go forward only, too. */
  const wasClose = new Map(
    (before.close ?? []).map((each) => [each.call.id, each]),
  );
  const close = next.close?.map((each) => {
    const old = wasClose.get(each.call.id);
    if (!old || movesOn(old.call, each.call)) return each;
    kept = true;
    return old;
  });
  return kept
    ? {
        ...next,
        calls,
        ...(close ? { close } : {}),
        pending: calls.filter((call) => call.state === "pending").length,
      }
    : next;
}

/** Every import a review follows: its held calls, and the set-aside pages'. */
function followedCalls(review: CuratorReview): CuratorReviewCall[] {
  return [...review.calls, ...(review.close ?? []).map((each) => each.call)];
}

/** The state update that lays `review` over what `id` shows. */
function laidOver(id: string, review: CuratorReview) {
  return (before: { id: string; review: CuratorReview } | undefined) => ({
    id,
    review: keepDecided(before?.id === id ? before.review : undefined, review),
  });
}

/** 62k: how often a review with a queued Import is read again. */
export const QUEUED_REVIEW_POLL_MS = 2_000;

/** 62k: the longest wait between reads while they keep failing. */
export const QUEUED_REVIEW_POLL_MAX_MS = 30_000;

/**
 * 62k (review finding 1): the wait before the next read of a review with a
 * queued Import, after `failures` reads in a row failed (an editor
 * restarting, a 5xx): 2 s, doubling to at most 30 s, never giving up.
 */
export function queuedPollDelay(failures: number): number {
  return Math.min(
    QUEUED_REVIEW_POLL_MS * 2 ** Math.max(0, failures),
    QUEUED_REVIEW_POLL_MAX_MS,
  );
}

/**
 * 67r: a queued Import (62k) that ended — a call queued at the last read
 * and not at this one — may have written a recipe: the tab's search
 * documents are read again if it did (`refreshContent`), so ⌘K finds it
 * without a reload. By the calls' ids, not their count: one landing as
 * another is queued leaves the count where it was.
 *
 * `undefined` is "not read yet" (a run switched to, still loading): what
 * was queued is kept, not taken as ended. A new `scope` (another run)
 * starts over without a check — the old run's calls leaving the screen
 * is not an import ending.
 */
export function useRefreshWhenQueuedEnds(
  queuedIds: readonly string[] | undefined,
  scope = "",
): void {
  const key =
    queuedIds === undefined ? undefined : [...queuedIds].sort().join("\n");
  const before = useRef({ scope, key });
  useEffect(() => {
    if (key === undefined) return;
    const last = before.current;
    before.current = { scope, key };
    if (last.scope !== scope || !last.key) return;
    const now = new Set(key ? key.split("\n") : []);
    if (last.key.split("\n").some((id) => !now.has(id))) {
      void refreshContent();
    }
  }, [key, scope]);
}

/**
 * `GET /api/agent/<id>/review`, read when `key` changes while `enabled`,
 * and again on `reload` (after a refused decision, 51d review 2). Every
 * answer goes through `keepDecided`.
 */
export function useReview(
  id: string | undefined,
  key: string,
  enabled: boolean,
): {
  review?: CuratorReview;
  set: (review: CuratorReview) => void;
  reload: () => void;
} {
  const [state, setState] = useState<{ id: string; review: CuratorReview }>();
  const [reads, setReads] = useState(0);
  /* 62k (review finding 1): each read's end, answered or not, and how many
   * failed in a row — the poll re-arms from every one. */
  const [ended, setEnded] = useState({ count: 0, failures: 0 });
  useEffect(() => {
    if (!id || !enabled) return;
    const controller = new AbortController();
    fetch(`/api/agent/${encodeURIComponent(id)}/review`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`The editor answered ${response.status}.`);
        }
        return response.json() as Promise<CuratorReview>;
      })
      .then((review) => {
        if (controller.signal.aborted) return;
        setState(laidOver(id, review));
        setEnded((before) => ({ count: before.count + 1, failures: 0 }));
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setEnded((before) => ({
          count: before.count + 1,
          failures: before.failures + 1,
        }));
      });
    return () => controller.abort();
  }, [id, key, enabled, reads]);
  /* 62k: while an Import is queued, read again every few seconds, so its
   * card goes Queued → Importing… → Imported (or Failed) on its own — after
   * a failed read too, more slowly, until nothing is queued. */
  const shown = state && state.id === id ? state.review : undefined;
  const onTheirWay =
    shown && followedCalls(shown).filter((call) => call.state === "queued");
  const queued = (onTheirWay?.length ?? 0) > 0;
  useRefreshWhenQueuedEnds(
    onTheirWay?.map((call) => `${call.job}:${call.id}`),
    id,
  );
  useEffect(() => {
    if (!id || !enabled || !queued) return;
    const timer = setTimeout(
      () => setReads((count) => count + 1),
      queuedPollDelay(ended.failures),
    );
    return () => clearTimeout(timer);
  }, [id, enabled, queued, ended]);
  return {
    ...(state && state.id === id ? { review: state.review } : {}),
    set: (review) => {
      if (id) setState(laidOver(id, review));
    },
    reload: () => setReads((count) => count + 1),
  };
}

/**
 * `POST /api/agent/<id>/review` (48b): apply or skip held calls. The
 * review as it now stands, or the editor's own words for why not. 51d's
 * result cards decide one call at a time through it.
 */
export async function postReview(
  id: string,
  decisions: {
    call: string;
    apply: boolean;
    add?: string[];
    remove?: string[];
    /** 53b: try a held import again after it failed on a taken slug. */
    retry?: boolean;
    /** 54a: import a pending one whose slug is taken at its `offerSlug`. */
    suffix?: boolean;
    /** 54a: with `suffix` / `retry`, the slug shown (refused if it moved). */
    slug?: string;
    /** 57c: a held new plan saved under this name. */
    name?: string;
    /** 62k: an Import queued as its own job; the answer doesn't wait. */
    queue?: boolean;
    /** "Import it anyway": with its site's name on the end, or without. */
    siteName?: boolean;
  }[],
): Promise<{ review: CuratorReview } | { error: string }> {
  try {
    const response = await fetch(
      `/api/agent/${encodeURIComponent(id)}/review`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decisions }),
      },
    );
    const body = (await response.json().catch(() => undefined)) as
      (CuratorReview & { error?: { message?: string } }) | undefined;
    if (!response.ok || !body?.calls) {
      return {
        error:
          body?.error?.message ?? `The editor answered ${response.status}.`,
      };
    }
    /* 65h: the app's icon badge reads the waiting count again. */
    curatorDecided();
    /* 67r: an Import or Save just wrote: ⌘K and /search read it again. */
    void refreshContent();
    return { review: body };
  } catch (failure) {
    return {
      error: `Couldn't reach the editor: ${failure instanceof Error ? failure.message : String(failure)}`,
    };
  }
}

/** The recipes a held `term_assign` would change: not already tagged. */
function tagRows(call: CuratorReviewCall): CuratorReviewRecipe[] {
  return (call.recipes ?? []).filter((recipe) => !recipe.alreadyTagged);
}

/** The recipes a held `term_assign` takes the term off (48b review). */
function removesOf(call: CuratorReviewCall): string[] {
  const input = call.input as { remove?: unknown } | undefined;
  return Array.isArray(input?.remove)
    ? input.remove.filter((slug): slug is string => typeof slug === "string")
    : [];
}

function termOf(call: CuratorReviewCall): string {
  const input = call.input as { slug?: unknown } | undefined;
  return typeof input?.slug === "string" ? input.slug : "";
}

/**
 * 63a (F1): a held import's tags, as its card says them: "tags main,
 * seafood (from your ask's words)" when an intent's code read them off the
 * ask, "tags main, seafood" when the call just carries them. 65b: a course
 * read off the page's category, and what a page-read tag rests on, are
 * said too — "tags snack (snack from the page's category “Appetizer”)",
 * "tags soup, vegetarian (from your ask's words; vegetarian if you take
 * the meatless choice: …)".
 */
function tagsWords(
  tags: unknown,
  held: CuratorReviewCall["held"],
): string | undefined {
  const list = Array.isArray(tags)
    ? tags.filter((tag): tag is string => typeof tag === "string" && !!tag)
    : [];
  if (list.length === 0) return undefined;
  const why = [
    ...(held.tagsFromAsk ? ["from your ask's words"] : []),
    ...(held.tagNotes ?? []),
  ];
  return `tags ${list.join(", ")}${why.length > 0 ? ` (${why.join("; ")})` : ""}`;
}

/** One held call's detail line, in words. */
export function detailLine(call: CuratorReviewCall): string | undefined {
  const input = (call.input ?? {}) as Record<string, unknown>;
  const held = call.held;
  switch (call.tool) {
    case "recipe_create":
    case "recipe_import": {
      const parts = [
        siteOf(held.url),
        held.slug ? `as /recipe/${held.slug}` : undefined,
        held.conflict ? "a recipe already has that address" : undefined,
        held.recipes?.length && held.recipes.length > 1
          ? held.recipes.map((recipe) => recipe.name).join(" · ")
          : undefined,
        /* 51b review 7: the approved import reads the notes the preview didn't. */
        held.notesOnApproval
          ? "its notes are read when you approve it"
          : undefined,
        /* 63a (F1): the tags it will carry, and whose they are. */
        call.tool === "recipe_import" ? tagsWords(input.tags, held) : undefined,
      ].filter(Boolean);
      return parts.length ? parts.join(" · ") : undefined;
    }
    case "recipe_update":
      return call.fields?.length
        ? `changes ${call.fields.join(", ")}`
        : undefined;
    case "recipe_import_list":
      return held.recipes?.length
        ? held.recipes.map((recipe) => recipe.name).join(" · ")
        : typeof input.url === "string"
          ? input.url
          : undefined;
    default:
      return undefined;
  }
}

const STATE_WORDS: Record<
  Exclude<CuratorReviewCall["state"], "pending">,
  string
> = {
  applied: "Saved",
  discarded: "Skipped by you — nothing written",
  failed: "Failed",
  expired:
    "Expired — its run was pruned before it was reviewed; nothing written",
  queued: "Queued — importing as its own job",
};

/** 54a: a pending import whose slug is taken: "Import as …" or skipped. */
function isTaken(call: CuratorReviewCall): call is CuratorReviewCall & {
  offerSlug: string;
  taken: NonNullable<CuratorReviewCall["taken"]>;
} {
  return (
    call.state === "pending" &&
    call.offerSlug !== undefined &&
    call.taken !== undefined
  );
}

function Decided({ call }: { call: CuratorReviewCall }) {
  if (call.state === "pending") return null;
  const landed = call.appliedSlug ?? call.held.slug;
  return (
    <p
      data-testid="curator-review-state"
      data-state={call.state}
      className={cn(
        "text-xs",
        call.state === "failed" ? "text-foreground" : "text-muted-foreground",
      )}
    >
      <span className="font-semibold">
        {call.state === "applied" && call.auto
          ? AUTO_APPROVED_WORDS
          : STATE_WORDS[call.state]}
      </span>
      {call.state === "applied" && call.auto && call.commit
        ? ` (commit ${call.commit.slice(0, 7)})`
        : ""}
      {call.state === "failed" && call.error ? `: ${call.error}` : ""}
      {call.state === "queued"
        ? call.importing
          ? ": importing now"
          : call.waitingFor
            ? `: ${call.waitingFor}`
            : ""
        : ""}
      {call.state === "failed" && call.retrySlug
        ? call.taken
          ? ` — ${takenWords(call.taken.slug, call.taken)}; it can be saved as “${call.retrySlug}”.`
          : ` — another recipe has its slug; it can be saved as “${call.retrySlug}”.`
        : ""}
      {call.state === "applied" && call.renamedFrom && landed
        ? call.chosen
          ? `: ${chosenWords(landed, call.renamedFrom, call.taken, "imported")}`
          : `: imported as “${landed}” (“${call.renamedFrom}” was taken by then)`
        : ""}
      {call.state === "applied" && call.appliedAdd
        ? ` (${call.appliedAdd.length} of ${(call.recipes ?? []).length})`
        : ""}
    </p>
  );
}

function CallInput({ call }: { call: CuratorReviewCall }) {
  return (
    <details className="text-xs">
      <summary className="inline-flex min-h-6 cursor-pointer items-center text-muted-foreground underline underline-offset-2">
        Show the call
      </summary>
      <p className="mt-1 font-mono text-muted-foreground">{call.tool}</p>
      <pre
        tabIndex={0}
        aria-label={`${call.phrase}: input`}
        className="mt-1 max-h-48 overflow-auto rounded border border-border bg-muted p-2 font-mono text-xs leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]"
      >
        {detailText(call.input)}
      </pre>
    </details>
  );
}

/** The tagging post-check (48a), moved into the review: what it left out. */
function Missed({ call }: { call: CuratorReviewCall }) {
  const parts = missedParts(call);
  if (!parts) return null;
  const missed = call.missed ?? [];
  const rest = (call.missedCount ?? 0) - missed.length;
  return (
    <div data-testid="curator-missed" className="text-sm">
      <p className="font-semibold">Check what it left out</p>
      <p data-testid="curator-missed-term">
        {parts.found && (
          <>
            {parts.found}
            {missed.length > 0 ? ": " : "."}
            {missed.map((recipe, index) => (
              <span key={recipe.slug}>
                {index > 0 ? ", " : ""}
                <Link
                  href={`/recipe/${recipe.slug}`}
                  className="underline underline-offset-2"
                >
                  {recipe.name ?? recipe.slug}
                </Link>
              </span>
            ))}
            {missed.length > 0 && (rest > 0 ? `, and ${rest} more.` : ".")}
          </>
        )}
        {parts.unseen && ` ${parts.unseen}.`}
      </p>
    </div>
  );
}

/**
 * "Review before it saves" (variant B, Db1–Db3): the run's held writes,
 * each ticked to start; a tagging change lists its recipes one by one, so
 * a wrong one can be unticked. Save applies the ticked ones exactly as the
 * model asked (narrowed, never widened), each as its own commit, and skips
 * the rest; Skip all skips everything. The model is not asked again.
 * Decided calls say how they went.
 */
export function ReviewPanel({
  id,
  review,
  model,
  onSaved,
  onFailed,
  blocked = false,
  onBusy,
}: {
  id: string;
  review: CuratorReview;
  /** Who suggested them, by name ("Claude Sonnet 5"). */
  model: string;
  onSaved: (review: CuratorReview) => void;
  /** A Save refused: read the review again (51d review 2). */
  onFailed?: () => void;
  /** A result card is saving: wait for it (51d review 2). */
  blocked?: boolean;
  /** This panel saving, or done. */
  onBusy?: (busy: boolean) => void;
}) {
  const pending = review.calls.filter((call) => call.state === "pending");
  /* Unticked calls, and unticked recipes of a tagging call ("call\0slug"). */
  const [off, setOff] = useState<ReadonlySet<string>>(() => new Set());
  /* 54a: taken-slug imports ticked for "Import as …" (unticked to start:
   * never another slug without the person's choice). */
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  /* 56c review 6: two held choices for one change ("Replace X" or "Save as
   * a new plan", a follow-up run's panel lists both): the first is ticked,
   * the other — its `alternativeTo` names the first — unticked to start,
   * and ticking one unticks the other, since a Save with both is refused. */
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const alternates = new Map<string, string>();
  for (const call of pending) {
    const first = call.held.alternativeTo;
    if (first && pending.some((other) => other.id === first)) {
      alternates.set(call.id, first);
    }
  }
  /* 58e2 review 2: two versions of one plan (a follow-up planned it
   * again): the newer is ticked, the older unticked to start — the same
   * one-or-the-other as 56c's pair — even when the newer is a card's or a
   * later run's, not this panel's. */
  for (const call of pending) {
    const newer =
      call.supersededBy?.call ??
      pending.find((other) => other.held.supersedes?.call === call.id)?.id;
    if (newer && newer !== call.id && !alternates.has(call.id)) {
      alternates.set(call.id, newer);
    }
  }
  /** 58e2 review 2: which version of a plan a pending call is, if one. */
  const versionOf = (
    call: CuratorReviewCall,
  ): "older" | "newer" | undefined => {
    if (call.supersededBy) return "older";
    const older = call.held.supersedes?.call;
    return older && pending.some((other) => other.id === older)
      ? "newer"
      : undefined;
  };
  const firsts = new Map(
    [...alternates].map(([alternate, first]) => [first, alternate]),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [said, setSaid] = useState("");
  const statusRef = useRef<HTMLParagraphElement>(null);
  /* 55a: each answered Save counts up, and the status line takes focus
   * once React has committed what it says. A requestAnimationFrame from
   * `submit` raced that commit: an update after an `await` renders in a
   * later task, a frame could come first, and the line was still empty —
   * `empty:hidden`, so `display: none` and not focusable — so focus stayed
   * on the body the unmounted Save button left it on. */
  const [answered, setAnswered] = useState(0);
  useEffect(() => {
    if (answered > 0) statusRef.current?.focus();
  }, [answered]);

  if (review.calls.length === 0) return null;

  const toggle = (key: string, on: boolean) =>
    setOff((before) => {
      const next = new Set(before);
      if (on) next.delete(key);
      else next.add(key);
      return next;
    });

  const choose = (key: string, on: boolean) =>
    setChosen((before) => {
      const next = new Set(before);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  /** Whether a (non-tagging) call is ticked. */
  const isOn = (call: CuratorReviewCall): boolean =>
    alternates.has(call.id)
      ? picked.has(call.id)
      : isTaken(call)
        ? chosen.has(call.id)
        : !off.has(call.id);

  /** 56c review 6: the other choice of a pending pair, if `call` has one. */
  const pairOf = (call: CuratorReviewCall): CuratorReviewCall | undefined => {
    const other = alternates.get(call.id) ?? firsts.get(call.id);
    return other ? pending.find((each) => each.id === other) : undefined;
  };

  /** 56c review 6: tick one of two choices, and so untick the other. */
  const pick = (key: string, on: boolean) => {
    const first = alternates.get(key);
    const alternate = firsts.get(key);
    if (first !== undefined) {
      setPicked((before) => {
        const next = new Set(before);
        if (on) next.add(key);
        else next.delete(key);
        return next;
      });
      if (on) toggle(first, false);
      return;
    }
    if (alternate !== undefined && on) {
      setPicked((before) => {
        const next = new Set(before);
        next.delete(alternate);
        return next;
      });
    }
    toggle(key, on);
  };

  /** What Save would write: changes ticked (a tagging call's recipes each). */
  const tickedOf = (call: CuratorReviewCall): number => {
    if (call.tool === "term_assign" && call.recipes) {
      const removes =
        removesOf(call).length > 0 && !off.has(`${call.id}\0remove`);
      return (
        tagRows(call).filter((recipe) => !off.has(`${call.id}\0${recipe.slug}`))
          .length + (removes ? 1 : 0)
      );
    }
    return isOn(call) ? 1 : 0;
  };
  const totalOf = (call: CuratorReviewCall): number =>
    call.tool === "term_assign" && call.recipes
      ? tagRows(call).length + (removesOf(call).length > 0 ? 1 : 0)
      : 1;
  const ticked = pending.reduce((sum, call) => sum + tickedOf(call), 0);
  const total = pending.reduce((sum, call) => sum + totalOf(call), 0);

  const send = async (applyTicked: boolean) => {
    const decisions = pending.map((call) => {
      if (!applyTicked) return { call: call.id, apply: false };
      if (call.tool === "term_assign" && call.recipes) {
        const add = tagRows(call)
          .filter((recipe) => !off.has(`${call.id}\0${recipe.slug}`))
          .map((recipe) => recipe.slug);
        const all = tagRows(call).length;
        const removes = removesOf(call).length > 0;
        const removeOn = removes && !off.has(`${call.id}\0remove`);
        if (add.length === 0 && !removeOn) {
          return { call: call.id, apply: false };
        }
        return {
          call: call.id,
          apply: true,
          ...(add.length !== all ? { add } : {}),
          ...(removes && !removeOn ? { remove: [] } : {}),
        };
      }
      if (isTaken(call)) {
        /* 54a: the person's choice of slug, or skipped. */
        return chosen.has(call.id)
          ? {
              call: call.id,
              apply: true,
              suffix: true,
              slug: call.offerSlug,
            }
          : { call: call.id, apply: false };
      }
      return { call: call.id, apply: isOn(call) };
    });
    await submit(decisions);
  };

  /** 53b's retry, from the panel (54a, finding 1): "Import as …" on a failure. */
  const retry = (call: CuratorReviewCall) =>
    submit([
      {
        call: call.id,
        apply: true,
        retry: true,
        ...(call.retrySlug ? { slug: call.retrySlug } : {}),
      },
    ]);

  const submit = async (decisions: Parameters<typeof postReview>[1]) => {
    setSaving(true);
    onBusy?.(true);
    setError(undefined);
    try {
      const answer = await postReview(id, decisions);
      if ("error" in answer) {
        setError(answer.error);
        onFailed?.();
        return;
      }
      const body = answer.review;
      const decided = body.calls.filter((call) =>
        decisions.some((before) => before.call === call.id),
      );
      const count = (state: CuratorReviewCall["state"]) =>
        decided.filter((call) => call.state === state).length;
      setSaid(
        [
          count("applied") ? `Saved ${count("applied")}` : "",
          count("discarded") ? `skipped ${count("discarded")}` : "",
          count("failed") ? `${count("failed")} failed` : "",
        ]
          .filter(Boolean)
          .join(", ")
          .replace(/^./, (letter) => letter.toUpperCase()) + ".",
      );
      setAnswered((before) => before + 1);
      onSaved(body);
    } finally {
      setSaving(false);
      onBusy?.(false);
    }
  };

  return (
    <section
      aria-labelledby="curator-review-heading"
      data-testid="curator-review"
      className={cn(
        "flex flex-col gap-3 rounded-xl border bg-card p-4",
        pending.length > 0 ? "border-primary border-[1.5px]" : "border-border",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2
          id="curator-review-heading"
          className="font-display text-xl font-bold tracking-tight"
        >
          {pending.length > 0 ? "Review before it saves" : "Reviewed"}
        </h2>
        <span
          data-testid="curator-review-mark"
          className="rounded-full bg-accent px-2 text-xs leading-6 text-accent-foreground"
        >
          suggested by {model}
        </span>
        {pending.length > 0 && (
          <span className="ml-auto text-xs text-muted-foreground">
            {ticked} of {total} ticked
          </span>
        )}
      </div>
      {pending.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Nothing is written until you save. Untick what doesn&apos;t belong.
        </p>
      )}

      <ol className="flex flex-col" aria-label="Held changes">
        {review.calls.map((call) => {
          const isPending = call.state === "pending";
          if (call.tool === "term_assign" && call.recipes) {
            const term = termOf(call);
            const rows = tagRows(call);
            const already = (call.recipes ?? []).filter(
              (recipe) => recipe.alreadyTagged,
            );
            return (
              <li
                key={call.id}
                data-testid="curator-review-call"
                data-tool={call.tool}
                data-state={call.state}
                className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0 first:pt-0"
              >
                <p className="font-semibold">{call.phrase}</p>
                <Decided call={call} />
                <ul className="flex flex-col gap-2">
                  {rows.map((recipe) => {
                    const key = `${call.id}\0${recipe.slug}`;
                    const on = !off.has(key);
                    const applied = call.appliedAdd
                      ? call.appliedAdd.includes(recipe.slug)
                      : call.state === "applied";
                    return (
                      <li
                        key={recipe.slug}
                        data-testid="curator-review-recipe"
                        data-on={String(isPending ? on : applied)}
                        className={cn(
                          "grid grid-cols-[2.75rem_3rem_minmax(0,1fr)] items-center gap-x-3",
                          !isPending && "grid-cols-[3rem_minmax(0,1fr)]",
                        )}
                      >
                        {isPending && (
                          <label className="flex size-11 cursor-pointer items-center justify-center">
                            <Checkbox
                              checked={on}
                              onCheckedChange={(value) =>
                                toggle(key, value === true)
                              }
                              aria-label={`Tag ${recipe.name} ${term}`}
                            />
                          </label>
                        )}
                        <ReviewThumb
                          slug={recipe.slug}
                          name={recipe.name}
                          {...(recipe.image ? { image: recipe.image } : {})}
                          className={cn(isPending && !on && "opacity-50")}
                        />
                        <div className="flex min-w-0 flex-col gap-1">
                          {recipe.missing ? (
                            <p className="font-medium">
                              {recipe.name}{" "}
                              <span className="text-xs text-muted-foreground">
                                not a recipe yet — a held import or create may
                                make it
                              </span>
                            </p>
                          ) : (
                            <Link
                              href={`/recipe/${recipe.slug}`}
                              className={cn(
                                "font-display font-semibold underline-offset-2 hover:underline [overflow-wrap:anywhere]",
                                isPending && !on && "text-muted-foreground",
                              )}
                            >
                              {recipe.name}
                            </Link>
                          )}
                          <p className="flex flex-wrap items-center gap-1 text-xs">
                            {(recipe.tags ?? []).slice(0, 6).map((tag) => (
                              <span
                                key={tag}
                                className="rounded border border-border px-1.5 leading-5 text-muted-foreground"
                              >
                                <TagName tag={tag} />
                              </span>
                            ))}
                            {isPending && on ? (
                              <span className="rounded border border-primary px-1.5 leading-5 font-semibold">
                                + {term}
                              </span>
                            ) : isPending ? (
                              <span className="text-muted-foreground">
                                skipped by you — stays as it is
                              </span>
                            ) : null}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {already.length > 0 && (
                  <p className="text-sm text-muted-foreground">
                    Already tagged, no change:{" "}
                    {already.map((recipe) => recipe.name).join(" · ")}
                  </p>
                )}
                {removesOf(call).length > 0 && (
                  <div className="flex items-center gap-3 text-sm">
                    {isPending && (
                      <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
                        <Checkbox
                          checked={!off.has(`${call.id}\0remove`)}
                          onCheckedChange={(value) =>
                            toggle(`${call.id}\0remove`, value === true)
                          }
                          aria-label={`Untag ${removesOf(call).join(", ")} ${term}`}
                        />
                      </label>
                    )}
                    <p data-testid="curator-review-remove">
                      Untag{" "}
                      {removesOf(call).length === 1 ? "recipe" : "recipes"}{" "}
                      {term}: {removesOf(call).join(", ")}
                    </p>
                  </div>
                )}
                {isPending && <Missed call={call} />}
                <CallInput call={call} />
              </li>
            );
          }
          const on = isOn(call);
          const taken = isTaken(call) ? call : undefined;
          const detail = detailLine(call);
          const target = call.target;
          return (
            <li
              key={call.id}
              data-testid="curator-review-call"
              data-tool={call.tool}
              data-state={call.state}
              className={cn(
                "grid items-start gap-x-3 border-t border-border py-3 first:border-t-0 first:pt-0",
                isPending
                  ? "grid-cols-[2.75rem_3rem_minmax(0,1fr)]"
                  : "grid-cols-[3rem_minmax(0,1fr)]",
              )}
            >
              {isPending && (
                <label className="flex size-11 cursor-pointer items-center justify-center">
                  <Checkbox
                    checked={on}
                    onCheckedChange={(value) =>
                      taken
                        ? choose(call.id, value === true)
                        : pick(call.id, value === true)
                    }
                    aria-label={
                      taken
                        ? `Import as ${taken.offerSlug}: ${call.phrase}`
                        : call.phrase
                    }
                    {...(taken
                      ? { "aria-describedby": `${id}-${call.id}-taken` }
                      : {})}
                  />
                </label>
              )}
              <ReviewThumb
                slug={target?.slug ?? call.held.slug ?? call.id}
                name={target?.name ?? call.held.name ?? call.phrase}
                {...(target?.image ? { image: target.image } : {})}
                className={cn(isPending && !on && "opacity-50")}
              />
              <div className="flex min-w-0 flex-col gap-1">
                <p
                  className={cn(
                    "font-display font-semibold [overflow-wrap:anywhere]",
                    isPending && !on && "text-muted-foreground",
                  )}
                >
                  {call.phrase}
                </p>
                {detail && (
                  <p className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {detail}
                  </p>
                )}
                {taken && (
                  /* 54a: a taken slug is the person's call. */
                  <p
                    id={`${id}-${call.id}-taken`}
                    data-testid="curator-review-taken"
                    className="border-l-2 border-warning pl-2 text-sm [overflow-wrap:anywhere]"
                  >
                    {takenWords(taken.taken.slug, taken.taken, taken.offerSlug)}
                    , or skipped.{" "}
                    <span className="text-muted-foreground">
                      {on
                        ? `Ticked: imported as “${taken.offerSlug}”.`
                        : `Skipped unless you tick “Import as ${taken.offerSlug}”.`}
                    </span>
                  </p>
                )}
                {isPending && versionOf(call) && (
                  /* 58e2 review 2: a plan planned again — one version is
                   * saved at most; the older keeps its tick box. */
                  <p
                    data-testid="curator-review-version"
                    data-version={versionOf(call)}
                    className="border-l-2 border-border pl-2 text-sm [overflow-wrap:anywhere]"
                  >
                    {versionOf(call) === "older"
                      ? pending.some(
                          (other) => other.id === call.supersededBy?.call,
                        )
                        ? "Older version — planned again below."
                        : "Older version — planned again in a later follow-up."
                      : "Newer version of the plan above."}{" "}
                    One of the two is saved at most.{" "}
                    <span className="text-muted-foreground">
                      {on
                        ? "Ticked: this one is saved."
                        : "Unticked: tick it to save this one instead."}
                    </span>
                  </p>
                )}
                {pairOf(call) && !versionOf(call) && (
                  /* 56c review 6: why one of the two starts unticked. */
                  <p
                    data-testid="curator-review-alternative"
                    className="border-l-2 border-border pl-2 text-sm [overflow-wrap:anywhere]"
                  >
                    One of two choices for one change, with “
                    {pairOf(call)!.phrase}”: one of them is saved at most.{" "}
                    <span className="text-muted-foreground">
                      {on
                        ? "Ticked: this one is saved, the other skipped."
                        : "Unticked: tick it to save this one instead."}
                    </span>
                  </p>
                )}
                {isPending &&
                  !on &&
                  !taken &&
                  !pairOf(call) &&
                  !versionOf(call) && (
                    <p className="text-xs text-muted-foreground">
                      skipped by you — nothing is written
                    </p>
                  )}
                <Decided call={call} />
                {call.state === "failed" && call.retrySlug && !review.live && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      className="min-h-9"
                      disabled={saving || blocked}
                      onClick={() => void retry(call)}
                    >
                      {saving ? "Saving…" : `Import as ${call.retrySlug}`}
                      <span className="sr-only">: {call.phrase}</span>
                    </Button>
                  </div>
                )}
                <CallInput call={call} />
              </div>
            </li>
          );
        })}
      </ol>

      <p
        ref={statusRef}
        tabIndex={-1}
        role="status"
        data-testid="curator-review-status"
        className="text-sm font-semibold empty:hidden"
      >
        {said}
      </p>
      {error && (
        <p role="alert" className="border-l-2 border-destructive pl-2 text-sm">
          {error}
        </p>
      )}
      {pending.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
          {review.live ? (
            <p className="text-sm text-muted-foreground">
              It is still working: review once it ends.
            </p>
          ) : (
            <>
              <Button
                type="button"
                className="min-h-11"
                disabled={saving || blocked}
                onClick={() => void send(true)}
              >
                {saving
                  ? "Saving…"
                  : ticked === 0
                    ? "Skip them all"
                    : `Save ${ticked} ${ticked === 1 ? "change" : "changes"}`}
              </Button>
              {ticked > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-11"
                  disabled={saving || blocked}
                  onClick={() => void send(false)}
                >
                  Skip all
                </Button>
              )}
              <span className="min-w-0 flex-1 basis-60 text-xs text-muted-foreground">
                Each change is its own commit: undo any of them from Git.
              </span>
            </>
          )}
        </div>
      )}
    </section>
  );
}
