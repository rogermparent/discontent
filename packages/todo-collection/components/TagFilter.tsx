"use client";

import { Button } from "@discontent/component-library/components/ui/button";

/** Show only what has one tag: a row of them, the most used first. */
export function TagFilter({
  tags,
  picked,
  onPick,
}: {
  tags: readonly string[];
  picked?: string;
  onPick: (tag?: string) => void;
}) {
  if (tags.length === 0 && !picked) return null;
  /* One that is on nothing any more can still be let go of. */
  const shown = picked && !tags.includes(picked) ? [picked, ...tags] : tags;
  return (
    <section
      aria-label="Only with a tag"
      className="-mx-4 flex shrink-0 gap-2 overflow-x-auto px-4 py-1"
    >
      {shown.map((tag) => (
        <Button
          key={tag}
          type="button"
          variant={tag === picked ? "default" : "outline"}
          aria-pressed={tag === picked}
          className="h-11 shrink-0 text-base"
          onClick={() => onPick(tag === picked ? undefined : tag)}
        >
          #{tag}
        </Button>
      ))}
    </section>
  );
}
