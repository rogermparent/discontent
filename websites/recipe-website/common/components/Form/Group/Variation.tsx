"use client";

import { useEffect, useState } from "react";
import { Split } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { SelectInput } from "@discontent/component-library/components/Form/inputs/Select";
import type { Picks } from "../../../util/alternatives";
import {
  checkPicks,
  formatItemPicks,
  staleLabel,
  type VariationView,
} from "../../../util/itemVariation";

/** What the select shows for no pick: the recipe as written. */
export const AS_WRITTEN = "";

/**
 * The recipe's variations, read when the row's recipe is chosen
 * (`GET /api/recipe/<slug>/variations`). `undefined` while loading or
 * when the read failed: the row then keeps what it stored, untouched.
 */
function useVariations(slug: string | undefined): VariationView[] | undefined {
  const [state, setState] = useState<{
    slug?: string;
    variations?: VariationView[];
  }>({});
  useEffect(() => {
    if (!slug) return;
    let live = true;
    fetch(`/api/recipe/${encodeURIComponent(slug)}/variations`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: { variations?: VariationView[] } | undefined) => {
        if (live && body?.variations) {
          setState({ slug, variations: body.variations });
        }
      })
      .catch(() => {
        /* Nothing to offer; the stored pick still submits. */
      });
    return () => {
      live = false;
    };
  }, [slug]);
  return slug && state.slug === slug ? state.variations : undefined;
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
}: {
  index: number;
  rowId: number;
  recipe?: string;
  picks: Picks;
  onPicks: (picks: Picks) => void;
  onSplit: (variation: VariationView) => void;
}) {
  const variations = useVariations(recipe);
  const checked = variations ? checkPicks(variations, picks) : undefined;
  /* Until the variations are read, the stored picks submit as they are. */
  const submitted = checked ? checked.known : picks;
  return (
    <>
      <input
        type="hidden"
        name={`items[${index}].pick`}
        value={formatItemPicks(submitted)}
      />
      {variations && variations.length > 0 && (
        <div
          className="mt-1 flex flex-col gap-2 rounded-md bg-muted/50 p-2"
          data-testid="group-item-variations"
        >
          {checked && checked.stale.length > 0 && (
            <p
              className="text-sm text-muted-foreground"
              data-testid="group-item-variation-stale"
            >
              The recipe no longer has{" "}
              {checked.stale.map((part) => `“${staleLabel(part)}”`).join(", ")};
              saving keeps it as written.
            </p>
          )}
          {variations.map((variation) => {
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
        </div>
      )}
    </>
  );
}
