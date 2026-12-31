"use client";

import { TagName } from "recipe-website-common/context/TagLabelsContext";
import Link from "next/link";
import { AlertTriangle, Check, ExternalLink, X } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import { Monogram } from "recipe-website-common/components/Homepage/Monogram";
import { PureRecipeImage } from "recipe-website-common/components/RecipeImage/PureRecipeImage";
import { takenWords } from "recipe-editor/controller/agent/held";
import type {
  WaitingItem,
  WaitingLine,
  WaitingRecipe,
} from "recipe-editor/controller/agent/waiting";
import {
  applyDecision,
  skipDecisions,
  tickable,
  tickedByDefault,
} from "recipe-editor/controller/agent/waitingWalk";
import { detailLine } from "./ReviewPanel";
import { PlanNameSave } from "./PlanNameSave";
import { When } from "./time";
import type { WaitingDecision } from "./useWaiting";

/** What kind of call it is, said as the eyebrow over its name. */
export function itemKindWords(item: WaitingItem): string {
  switch (item.kind) {
    case "import":
      return item.yours ? "A close call" : "A new pick";
    case "plan":
      return item.older ? "An older version of a plan" : "A new plan";
    case "replace":
      return item.call.tool === "shopping_replace"
        ? "Replace a shopping list"
        : "Replace a plan";
    case "tag":
      return "A tagging";
    case "ready":
      return "Ready to cook";
    default:
      return "A change";
  }
}

/** The line it came from, as the list's tape says it. */
export function lineWords(line: WaitingLine): string {
  return line.part ? `line ${line.part.index} of ${line.part.of}` : "the ask";
}

export { applyDecision, skipDecisions, tickable, tickedByDefault };

/** A recipe of yours beside the pick: its photo, name, site, tags, lines. */
function Yours({ recipe, big }: { recipe: WaitingRecipe; big: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
        Yours
      </span>
      <div
        aria-hidden
        className={cn(
          "aspect-square w-full overflow-hidden rounded-md",
          big && "max-h-72",
        )}
      >
        {recipe.image ? (
          <PureRecipeImage
            slug={recipe.slug}
            image={recipe.image}
            alt=""
            width={480}
            height={480}
            className="h-full w-full object-cover"
            fallback={<Monogram label={recipe.name} />}
          />
        ) : (
          <Monogram label={recipe.name} />
        )}
      </div>
      {recipe.missing ? (
        <span className="text-sm font-semibold">{recipe.name}</span>
      ) : (
        <Link
          href={`/recipe/${recipe.slug}`}
          className="text-sm font-semibold underline underline-offset-2 [overflow-wrap:anywhere]"
        >
          {recipe.name}
        </Link>
      )}
      {recipe.site && (
        <span className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {recipe.site}
        </span>
      )}
      {(recipe.tags?.length ?? 0) > 0 && (
        <span className="text-xs text-muted-foreground">
          {recipe.tags?.slice(0, 6).map((tag, index) => (
            <span key={tag}>
              {index > 0 ? " · " : ""}
              <TagName tag={tag} />
            </span>
          ))}
        </span>
      )}
      {(recipe.ingredients?.length ?? 0) > 0 && (
        <span className="text-sm [overflow-wrap:anywhere]">
          {recipe.ingredients?.join(", ")}
        </span>
      )}
    </div>
  );
}

/** The pick as a tile (its page's photo is not kept by the run). */
function PickTile({ item, big }: { item: WaitingItem; big: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
        The pick
      </span>
      <div
        className={cn(
          "aspect-square w-full overflow-hidden rounded-md",
          big && "max-h-72",
        )}
      >
        <Monogram label={item.name} />
      </div>
      <span className="text-sm font-semibold [overflow-wrap:anywhere]">
        {item.name}
      </span>
      {item.site && (
        <span className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {item.site}
        </span>
      )}
    </div>
  );
}

/** "Meets “quick”", "Misses “weeknight”", one line each with its mark. */
function Musts({ item }: { item: WaitingItem }) {
  if (!item.meets?.length && !item.misses?.length) return null;
  return (
    <ul className="flex flex-col gap-1 text-sm" data-testid="waiting-musts">
      {item.meets?.map((must) => (
        <li key={`m-${must}`} className="flex items-start gap-1.5">
          <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            <span className="sr-only">Meets </span>“{must}”
          </span>
        </li>
      ))}
      {item.misses?.map((must) => (
        <li key={`x-${must}`} className="flex items-start gap-1.5">
          <X aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
          <span>Misses “{must}”</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * 65e: one held call in full — the "Waiting on you" pane on a wide screen
 * (B), and one decision filling the walk (C). What its run knew: the
 * page and its site, why it was picked, the musts it meets and misses,
 * its quota, the tags it carries from your ask's words, and — when its
 * slug is one of yours — your recipe beside it. Its actions are the run
 * card's own: Import (queued, 62k) or "Import as <slug>-<site>" (54a),
 * Save, a plan's name prompt (57c), Skip; a replace is compared in its
 * run (the Before/After, 56c). "Open its run" keeps the run's story a
 * click away: notes, chips and Run again, the day grid, Continue with
 * Claude.
 */
export function DecisionCard({
  line,
  item,
  size,
  headingId,
  headingRef,
  busy,
  error,
  errorId,
  onDecide,
  later,
  position,
}: {
  line: WaitingLine;
  item: WaitingItem;
  /** The pane beside the list, or the walk's whole screen. */
  size: "pane" | "walk";
  headingId: string;
  headingRef?: Ref<HTMLHeadingElement>;
  busy: boolean;
  error?: string;
  errorId?: string;
  /** One decision, or a row's several (a replace's Skip skips its pair). */
  onDecide: (decisions: WaitingDecision[]) => void;
  /** The walk's Later: leave it held and go on. */
  later?: ReactNode;
  /** "Decision 2 of 9". */
  position?: string;
}) {
  const walk = size === "walk";
  const call = item.call;
  const pending = call.state === "pending";
  /* A plan's shopping add waits for the plan. */
  const waits = call.waitsFor;
  const disabled = busy || line.live || !pending || waits !== undefined;
  const takenId = `${headingId}-taken`;
  const taken = call.taken && call.offerSlug ? call.taken : undefined;
  const detail =
    item.kind === "change" || item.kind === "tag"
      ? detailLine(call)
      : undefined;
  const runHref = `/curator?run=${encodeURIComponent(line.run)}`;
  const Heading = walk ? "h2" : "h3";

  let actions: ReactNode;
  if (line.live) {
    actions = (
      <p className="text-sm text-muted-foreground">
        Its run is still working: decide once it finishes.
      </p>
    );
  } else if (!pending) {
    actions = null;
  } else if (item.kind === "plan") {
    actions = (
      <PlanNameSave
        suggested={item.name}
        words="Save plan"
        label={`Save plan ${item.name}`}
        disabled={disabled}
        busy={busy}
        {...(error && errorId ? { error, errorId } : {})}
        onSave={(name) => onDecide([{ call: call.id, apply: true, name }])}
      />
    );
  } else if (
    item.kind === "replace" ||
    item.kind === "tag" ||
    item.kind === "ready"
  ) {
    /* 56c's Before/After, a tagging's recipes, untags and the post-check
     * (48a), or (65i2) a ready update's parts before and after: read in its
     * run, never applied whole from here. */
    actions = (
      <Button asChild size={walk ? "lg" : "default"}>
        <Link href={runHref}>
          {item.kind === "replace" ? "Compare in its run" : "Review in its run"}
          <span className="sr-only">: {item.name}</span>
        </Link>
      </Button>
    );
  } else if (taken && call.offerSlug) {
    actions = (
      <Button
        type="button"
        size={walk ? "lg" : "default"}
        disabled={disabled}
        aria-describedby={takenId}
        onClick={() =>
          onDecide([
            {
              call: call.id,
              apply: true,
              suffix: true,
              slug: call.offerSlug,
              queue: true,
            },
          ])
        }
      >
        Import as {call.offerSlug}
        <span className="sr-only">: {item.name}</span>
      </Button>
    );
  } else {
    const words = item.kind === "import" ? "Import" : "Save";
    actions = (
      <Button
        type="button"
        size={walk ? "lg" : "default"}
        disabled={disabled}
        aria-label={`${words} ${item.name}`}
        onClick={() => onDecide([applyDecision(item)])}
      >
        {busy ? (item.kind === "import" ? "Queuing…" : "Saving…") : words}
      </Button>
    );
  }

  return (
    <article
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-3"
      data-testid="waiting-decision"
      data-call={call.id}
    >
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
        <span>{position ?? itemKindWords(item)}</span>
        <span aria-hidden>·</span>
        <span className="normal-case tracking-normal">
          {lineWords(line)},{" "}
          <span data-testid="curator-time">
            <When epoch={line.at} />
          </span>
        </span>
      </p>
      <Heading
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
        className={cn(
          "m-0 font-display font-bold tracking-tight [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          walk ? "text-3xl sm:text-4xl" : "text-2xl",
        )}
      >
        {item.name}
      </Heading>
      <p className="text-sm [overflow-wrap:anywhere]">
        <span className="text-muted-foreground">From </span>“{line.ask}”
      </p>
      {item.url && (
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-6 items-center gap-1 self-start font-mono text-sm underline underline-offset-2 [overflow-wrap:anywhere]"
        >
          {item.site ?? item.url}
          <ExternalLink aria-hidden className="size-3.5 shrink-0" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      )}
      {item.kind === "import" && item.yours ? (
        <div className="grid grid-cols-2 gap-3" data-testid="waiting-compare">
          <PickTile item={item} big={walk} />
          <Yours recipe={item.yours} big={walk} />
        </div>
      ) : null}
      {taken && (
        <p
          id={takenId}
          className="flex items-start gap-2 rounded-md border border-warning p-2 text-sm [overflow-wrap:anywhere]"
        >
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            {takenWords(taken.slug, taken, call.offerSlug)}, or skipped. It was
            not ticked for you.
          </span>
        </p>
      )}
      {item.why && (
        <p
          className={cn(
            "[overflow-wrap:anywhere]",
            walk ? "text-base" : "text-sm",
          )}
        >
          {item.why}
        </p>
      )}
      <Musts item={item} />
      {(item.group || item.tags?.length) && (
        <p className="flex flex-wrap gap-1.5 text-xs">
          {item.group && (
            <span className="rounded-full border border-border px-2 leading-6">
              for “{item.group}”
            </span>
          )}
          {item.tags?.length ? (
            <span className="rounded-full border border-border px-2 leading-6">
              tags from your ask&apos;s words: {item.tags.join(", ")}
            </span>
          ) : null}
        </p>
      )}
      {item.plan && (
        <ol className="flex flex-col gap-1 text-sm" data-testid="waiting-plan">
          {item.plan.items.map((dish, index) => (
            <li key={`${dish.slug}-${index}`} className="flex gap-2">
              <span className="shrink-0 font-semibold">{dish.label}</span>
              <Link
                href={`/recipe/${dish.slug}`}
                className="underline underline-offset-2 [overflow-wrap:anywhere]"
              >
                {dish.name}
              </Link>
            </li>
          ))}
        </ol>
      )}
      {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
      {item.kind === "replace" && (
        <p className="text-sm">
          Its run shows the{" "}
          {item.call.tool === "shopping_replace" ? "list" : "plan"} before and
          after; Replace is saved there, or it can be saved as a new one. Skip
          here skips both.
        </p>
      )}
      {item.kind === "tag" && (
        <p className="text-sm">
          Its run shows each recipe it tags or untags, ticked one by one, and
          what its search found and it left out.
        </p>
      )}
      {item.kind === "ready" && (
        <p className="text-sm">
          Its run shows the recipe before and after — its groups, what each step
          uses, its times — and saves it there. It fails if the recipe changed
          since.
        </p>
      )}
      {item.older && (
        <p className="text-sm" data-testid="waiting-older">
          An older version: a later run planned this again. Save one of the two
          at most.
        </p>
      )}
      {pending && waits && (
        <p className="text-sm" data-testid="waiting-waits">
          Save the plan{waits.name ? ` “${waits.name}”` : ""} first: this puts
          it on the shopping list.
        </p>
      )}
      {error && (
        <p
          id={errorId}
          role="alert"
          className="border-l-2 border-destructive pl-2 text-sm"
        >
          {error}
        </p>
      )}
      <div
        data-testid="waiting-actions"
        className={cn(
          "flex flex-wrap items-center gap-2",
          /* The walk's thumb zone: pinned to the dialog's foot. */
          walk &&
            "sticky bottom-0 -mx-4 border-t border-border bg-background px-4 py-3 sm:static sm:mx-0 sm:border-0 sm:p-0",
        )}
      >
        {actions}
        {pending && !line.live && (
          <Button
            type="button"
            variant="outline"
            size={walk ? "lg" : "default"}
            disabled={busy}
            aria-label={`Skip ${item.name}`}
            onClick={() => onDecide(skipDecisions(item))}
          >
            Skip
          </Button>
        )}
        {later}
      </div>
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
        <Link href={runHref} className="underline underline-offset-2">
          Open its run
          <span className="sr-only">: {line.ask}</span>
        </Link>
        {item.kind === "plan" && (
          <span className="text-muted-foreground">
            its day grid, wishes and Run again are there
          </span>
        )}
      </p>
    </article>
  );
}
