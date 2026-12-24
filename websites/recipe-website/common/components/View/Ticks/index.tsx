"use client";

import type { ComponentProps } from "react";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { cookProgress } from "../../../state/kinds";
import { useAppState } from "../../../state/useAppState";
import { useChoices } from "../Choices";
import {
  changeProgress,
  cookAbout,
  stepElsewhere,
  toggled,
  type TickList,
} from "./cookProgress";

/** What this recipe's ticks are about, on the reader's path. */
export function useCookAbout(slug: string): string {
  const context = useChoices();
  return cookAbout(slug, context?.choices, context?.picks);
}

/**
 * A box on the recipe's page: an ingredient gathered or a step done, the same
 * tick in the cook view. Each reads its own, so ticking one draws no list
 * again.
 */
export function TickBox({
  about,
  list,
  tick,
  ...props
}: {
  about: string;
  list: TickList;
  /** Its name in the list (`ingredientTicks`, `stepTicks`). */
  tick: string;
} & Pick<ComponentProps<typeof Checkbox>, "className" | "aria-label">) {
  const [kept] = useAppState(cookProgress, about);
  return (
    <Checkbox
      {...props}
      checked={kept?.[list].includes(tick) ?? false}
      onCheckedChange={() =>
        changeProgress(about, (progress) => {
          const next = toggled(progress, list, tick);
          return list === "done" ? stepElsewhere(next) : next;
        })
      }
    />
  );
}
