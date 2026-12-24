"use client";

import {
  Suspense,
  lazy,
  useRef,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { cn } from "@discontent/component-library/lib/utils";
import { MassagedRecipeEntry } from "../../controller/data/read";
import type { FacetModel } from "../../util/facets";
import { PureRecipeImage } from "../RecipeImage/PureRecipeImage";
import { highlightText } from "../SearchList";
import {
  RecipeCard,
  RecipeCardLink,
  RecipeCardName,
  RecipeCardPlaceholder,
  recipeCardImageClassName,
} from "../List/shared";
import { recipeMeta, whyMatch } from "./searchView";
import type { TextHit } from "../../util/textMatch";
import { SELECT_SLUG_ATTR, useSearchSelect } from "./searchSelectContext";

/* 65j: only a page in Select mode loads the checkbox. */
const SelectCheck = lazy(() => import("./SelectCheck"));

/** How long a touch holds before it starts selecting (65j). */
const LONG_PRESS_MS = 500;
/** How far a finger may drift and still be a press, not a scroll. */
const PRESS_SLOP_PX = 10;

/**
 * The search highlight from the theme's tokens (43s, canvas B) rather than
 * the browser's yellow `<mark>`: a tint of the accent with an underline in
 * it, the text keeping its own colour. A class for the page (and the
 * palette) to carry, so no other page's marks move.
 */
export const SEARCH_MARKS =
  "[&_mark]:rounded-[2px] [&_mark]:bg-primary/15 [&_mark]:px-px [&_mark]:text-inherit [&_mark]:shadow-[inset_0_-2px_0_var(--primary)]";

/**
 * One result on `/search` (43s): a 4:5 picture, the name with the free text
 * marked, a mono meta line (what it is · how long), and the "why" line —
 * the ingredient the words matched, its amount in mono, or the description
 * when that is where they matched. A recipe only its steps or notes brought
 * in (71a) says which step or note instead, and the words around it.
 */
export function SearchCard({
  recipe,
  model,
  highlightQuery,
  words,
  onOpen,
  found,
}: {
  recipe: MassagedRecipeEntry;
  model: FacetModel;
  /** The query's free text — never its filters (`highlightText`). */
  highlightQuery: string;
  /** The same, folded into words (`queryWords`). */
  words: readonly string[];
  onOpen?: () => void;
  /** 71a: the step or note the words were found in. */
  found?: TextHit;
}) {
  const { slug, name, image } = recipe;
  const meta = recipeMeta(model, recipe);
  const why = found ? undefined : whyMatch(recipe, words);
  const select = useSearchSelect();
  const press = useRef<{
    timer?: ReturnType<typeof setTimeout>;
    x: number;
    y: number;
    fired: boolean;
  }>({ x: 0, y: 0, fired: false });
  const active = !!select?.active;
  const picked = active && !!select?.isPicked(slug);

  const cancelPress = () => {
    clearTimeout(press.current.timer);
    press.current.timer = undefined;
  };
  /* 65j: on a phone, a long press on a card starts selecting with it. */
  const onPointerDown = (event: PointerEvent<HTMLAnchorElement>) => {
    /* A press that fired with no click after it (a held touch) is over. */
    press.current.fired = false;
    if (!select || active || event.pointerType === "mouse") return;
    cancelPress();
    press.current = {
      x: event.clientX,
      y: event.clientY,
      fired: false,
      timer: setTimeout(() => {
        press.current.timer = undefined;
        press.current.fired = true;
        select.start(slug);
      }, LONG_PRESS_MS),
    };
  };
  const onPointerMove = (event: PointerEvent<HTMLAnchorElement>) => {
    if (!press.current.timer) return;
    const dx = event.clientX - press.current.x;
    const dy = event.clientY - press.current.y;
    if (Math.hypot(dx, dy) > PRESS_SLOP_PX) cancelPress();
  };
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (press.current.fired) {
      /* The click that ends a long press opens nothing. */
      press.current.fired = false;
      event.preventDefault();
      return;
    }
    if (active && select) {
      /* While selecting, the whole card is the checkbox's to toggle. */
      event.preventDefault();
      select.toggle(slug);
      return;
    }
    onOpen?.();
  };

  const card = (
    <RecipeCard>
      <RecipeCardLink
        href={`/recipe/${slug}`}
        onClick={select ? onClick : onOpen}
        {...(select
          ? {
              onPointerDown,
              onPointerMove,
              onPointerUp: cancelPress,
              onPointerCancel: cancelPress,
              onPointerLeave: cancelPress,
              onContextMenu: (event: MouseEvent<HTMLAnchorElement>) => {
                if (press.current.timer || press.current.fired) {
                  event.preventDefault();
                }
              },
              /* The checkbox is the tab stop while selecting. */
              ...(active ? { tabIndex: -1 } : {}),
              className:
                "[@media(pointer:coarse)]:select-none [@media(pointer:coarse)]:[-webkit-touch-callout:none]",
            }
          : {})}
      >
        <div className="aspect-[4/5] w-full overflow-hidden bg-muted">
          {image ? (
            <PureRecipeImage
              slug={slug}
              image={image}
              alt=""
              width={400}
              height={500}
              className={recipeCardImageClassName}
              fallback={<RecipeCardPlaceholder name={name} />}
            />
          ) : (
            <RecipeCardPlaceholder name={name} />
          )}
        </div>
        <RecipeCardName className="mb-0 mt-1.5">
          {highlightText(name, highlightQuery) || name}
        </RecipeCardName>
        {meta.length > 0 && (
          <p
            data-testid="card-meta"
            className="mx-2 mt-0.5 font-mono text-xs tabular-nums text-muted-foreground"
          >
            {meta.join(" · ")}
          </p>
        )}
        {found && (
          <p
            data-testid="card-found"
            className="mx-2 mt-1.5 line-clamp-4 text-xs text-muted-foreground"
          >
            <b className="font-mono text-[0.7rem] font-medium tabular-nums text-primary">
              {found.field === "steps" ? "Step" : "Note"} {found.number}
            </b>{" "}
            {highlightText(found.text, highlightQuery) || found.text}
          </p>
        )}
        {why?.kind === "ingredient" && (
          <p
            data-testid="card-why"
            className="mx-2 mt-1.5 flex items-baseline gap-1.5 text-xs"
          >
            {why.amount && (
              <b className="shrink-0 font-mono text-[0.7rem] font-medium tabular-nums text-primary">
                {why.amount}
              </b>
            )}{" "}
            <span className="min-w-0 line-clamp-2">
              {highlightText(why.rest, highlightQuery) || why.rest}
            </span>
          </p>
        )}
        {why?.kind === "description" && (
          <p
            data-testid="card-why"
            className="mx-2 mt-1.5 line-clamp-2 text-xs text-muted-foreground"
          >
            {highlightText(why.text, highlightQuery) || why.text}
          </p>
        )}
        <span aria-hidden className="block pb-2.5" />
      </RecipeCardLink>
    </RecipeCard>
  );
  /* No Select mode (the export, a guest): the card's markup as it was. */
  if (!select) return card;
  return (
    <div
      {...{ [SELECT_SLUG_ATTR]: slug }}
      className={cn(
        "relative h-full rounded-lg",
        picked && "ring-2 ring-primary ring-offset-2 ring-offset-background",
      )}
    >
      {card}
      {active && (
        <Suspense fallback={null}>
          <SelectCheck
            name={name}
            checked={picked}
            onToggle={() => select.toggle(slug)}
          />
        </Suspense>
      )}
    </div>
  );
}
