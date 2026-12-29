"use client";

/**
 * Which of a swap's ingredients this browser's list on What can I make? has.
 * Loaded when a panel opens: the names are read as Make reads them, and that
 * reader is too big for every recipe page.
 */
import { useMemo } from "react";
import { parseIngredientLine } from "../../../util/ingredientNames";
import { parseInventoryItem, satisfies } from "../../../util/makeable";
import { useInventory } from "../../MakePage/useInventory";

export function onShelf(needs: readonly string[], have: string[]): string[] {
  const items = have.map(parseInventoryItem);
  return needs.filter((need) => {
    const [requirement] = parseIngredientLine(need);
    return requirement && items.some((item) => satisfies(item, requirement));
  });
}

export function OnShelf({ needs }: { needs: readonly string[] }) {
  const { have } = useInventory();
  const found = useMemo(() => onShelf(needs, have), [needs, have]);
  if (found.length === 0) return null;
  return (
    <p data-testid="swap-on-shelf" className="mt-1">
      On your shelf: {found.join(", ")}.
    </p>
  );
}
