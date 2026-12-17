"use client";

import { useEffect, useState } from "react";
import { Split } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { SelectInput } from "@discontent/component-library/components/Form/inputs/Select";
import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";
import type { Picks } from "../../../util/alternatives";
import { FILL_VALUE_MAX, type Fills } from "../../../util/fills";
import {
  checkFills,
  checkPicks,
  formatItemFills,
  formatItemPicks,
  pickedLabels,
  staleLabel,
  type FillView,
  type VariationView,
} from "../../../util/itemVariation";

/** What the select shows for no pick: the recipe as written. */
export const AS_WRITTEN = "";

/**
 * The recipe's variations, read when the row's recipe is chosen
 * (`GET /api/recipe/<slug>/variations`). `undefined` while loading or
 * when the read failed: the row then keeps what it stored, untouched.
 */
interface RecipeVariations {
  variations: VariationView[];
  /** 65k2: its fill-ins. */
  fills: FillView[];
}

function useVariations(slug: string | undefined): RecipeVariations | undefined {
  const [state, setState] = useState<{
    slug?: string;
    read?: RecipeVariations;
  }>({});
  useEffect(() => {
    if (!slug) return;
    let live = true;
    fetch(`/api/recipe/${encodeURIComponent(slug)}/variations`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then(
        (
          body:
            { variations?: VariationView[]; fills?: FillView[] } | undefined,
        ) => {
          if (live && body?.variations) {
            setState({
              slug,
              read: { variations: body.variations, fills: body.fills ?? [] },
            });
          }
        },
      )
      .catch(() => {
        /* Nothing to offer; the stored pick still submits. */
      });
    return () => {
      live = false;
    };
  }, [slug]);
  return slug && state.slug === slug ? state.read : undefined;
}

/**
 * 65k: a recipe row's variation in the group form — one "Variation" select
 * per thing the recipe lets a cook pick (a `choice` set, an "X or Y"
 * line): "As written", then each option. "Split by variation" turns the
 * row into one row per option, keeping its scale, label and note.
 *
 * The picks submit as one hidden value, `items[i].pick`
 * (`formatItemPicks`). A stored pick the recipe no longer has is shown
 * as such and dropped from what submits, so saving reads the recipe as
 * written for it.
 */
export function VariationFields({
  index,
  rowId,
  recipe,
  picks,
  onPicks,
  onSplit,
  fills = {},
  onFills,
  label = "",
  onLabel,
}: {
  index: number;
  rowId: number;
  recipe?: string;
  picks: Picks;
  onPicks: (picks: Picks) => void;
  onSplit: (variation: VariationView) => void;
  /** 65k2: the row's fill-ins, typed per row. */
  fills?: Fills;
  onFills?: (fills: Fills) => void;
  /** 65k2: the batch's typed name; blank is its picks and fills joined. */
  label?: string;
  onLabel?: (label: string) => void;
}) {
  const read = useVariations(recipe);
  const variations = read?.variations;
  const fillViews = read?.fills ?? [];
  const checked = variations ? checkPicks(variations, picks) : undefined;
  /* Until the variations are read, the stored picks submit as they are. */
  const submitted = checked ? checked.known : picks;
  /* 65k2: fills the recipe no longer has are said and dropped too. */
  const fillCheck = read
    ? checkFills(
        fillViews.map(({ key, default: words }) => ({ key, default: words })),
        fills,
      )
    : undefined;
  const fillsSubmitted = fillCheck ? fillCheck.known : fills;
  const stale = [
    ...(checked?.stale ?? []).map(staleLabel),
    ...(fillCheck?.stale ?? []).map((key) => key.replace(/-/g, " ")),
  ];
  /* The name it goes by with none typed: "almonds + apricot". */
  const defaultLabel = [
    ...(variations ? pickedLabels(variations, submitted) : []),
    ...fillViews.flatMap((view) =>
      fillsSubmitted[view.key] ? [fillsSubmitted[view.key]] : [],
    ),
  ].join(" + ");
  const offers =
    (variations?.length ?? 0) > 0 || fillViews.length > 0 || stale.length > 0;
  return (
    <>
      <input
        type="hidden"
        name={`items[${index}].pick`}
        value={formatItemPicks(submitted)}
      />
      <input
        type="hidden"
        name={`items[${index}].fills`}
        value={formatItemFills(fillsSubmitted)}
      />
      <input
        type="hidden"
        name={`items[${index}].variationLabel`}
        value={label.trim()}
      />
      {offers && (
        <div
          className="mt-1 flex flex-col gap-2 rounded-md bg-muted/50 p-2"
          data-testid="group-item-variations"
        >
          {stale.length > 0 && (
            <p
              className="text-sm text-muted-foreground"
              data-testid="group-item-variation-stale"
            >
              The recipe no longer has{" "}
              {stale.map((words) => `“${words}”`).join(", ")}; saving keeps it
              as written.
            </p>
          )}
          {(variations ?? []).map((variation) => {
            const id = `group-form-item-${rowId}-variation-${variation.key}`;
            return (
              <div
                key={variation.key}
                className="flex flex-row flex-wrap items-end gap-2"
              >
                <SelectInput
                  id={id}
                  label={`Variation: ${variation.label}`}
                  className="min-w-48 grow"
                  value={submitted[variation.key] ?? AS_WRITTEN}
                  onValueChange={(value) => {
                    const next = { ...submitted };
                    if (value === AS_WRITTEN) delete next[variation.key];
                    else next[variation.key] = value;
                    onPicks(next);
                  }}
                  options={[
                    { value: AS_WRITTEN, label: "As written" },
                    ...variation.options.map((option) => ({
                      value: option.slug,
                      label: option.label,
                    })),
                  ]}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mb-1"
                  onClick={() => onSplit(variation)}
                >
                  <Split aria-hidden />
                  Split by {variation.label}
                </Button>
              </div>
            );
          })}
          {/* 65k2: each fill-in, the line's own words as its placeholder. */}
          {fillViews.map((view) => (
            <TextInput
              key={view.key}
              name={`group-form-item-${rowId}-fill-${view.key}`}
              id={`group-form-item-${rowId}-fill-${view.key}`}
              label={`Fill in: ${view.name}`}
              placeholder={view.default}
              value={fillsSubmitted[view.key] ?? ""}
              onChange={(event) => {
                const value = event.target.value.slice(0, FILL_VALUE_MAX);
                const next = { ...fillsSubmitted };
                if (value.trim()) next[view.key] = value;
                else delete next[view.key];
                onFills?.(next);
              }}
            />
          ))}
          {(fillViews.length > 0 || Object.keys(submitted).length > 0) && (
            <TextInput
              name={`group-form-item-${rowId}-variation-label`}
              id={`group-form-item-${rowId}-variation-label`}
              label="Batch name"
              placeholder={defaultLabel || "As written"}
              value={label}
              onChange={(event) => onLabel?.(event.target.value.slice(0, 80))}
            />
          )}
        </div>
      )}
    </>
  );
}
