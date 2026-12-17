"use client";

import { Checkbox } from "@discontent/component-library/components/ui/checkbox";

/**
 * A result card's checkbox in Select mode (65j): the site's `Checkbox`,
 * drawn 24 px on a card-coloured box inside a 44 px target over the
 * picture's corner (the `label` around it takes the clicks the box misses).
 * Its accessible name is the recipe's. Loaded lazily by `SearchCard`, so a
 * page without Select never loads it.
 */
export default function SelectCheck({
  name,
  checked,
  onToggle,
}: {
  name: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <label className="absolute left-1 top-1 z-10 flex size-11 cursor-pointer items-center justify-center">
      <Checkbox
        checked={checked}
        onCheckedChange={onToggle}
        aria-label={`Select ${name}`}
        data-testid="search-select-check"
        className="size-6 rounded-[5px] border-2 bg-card shadow-sm [&_svg]:size-4"
      />
    </label>
  );
}
