"use client";

import { useState } from "react";
import { Refrigerator } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { putAwayLeftover } from "recipe-editor/controller/actions/leftovers";
import { useOffline } from "@/pwa/offlineState";
import { LeftoverForm, newLeftover } from "./LeftoverForm";

/**
 * "Any left?", once a dish is logged as made: asked there and then, while the
 * pot is still out, on the recipe page and at the end of the cook view.
 */
export function AnyLeft({
  recipe,
  made,
  size,
  onClose,
}: {
  recipe: string;
  /** The day it was logged for. */
  made: string;
  size: "sm" | "default";
  /** `said`: what was put away, or nothing. */
  onClose: (said?: string) => void;
}) {
  const offline = useOffline();
  const [open, setOpen] = useState(false);
  if (offline) return null;
  if (open) {
    return (
      <LeftoverForm
        start={{ ...newLeftover(), made }}
        placing
        save={({ portions, place, made: day, eatBy }) =>
          putAwayLeftover({
            recipe,
            portions,
            place,
            made: day,
            ...(eatBy ? { eatBy } : {}),
          })
        }
        onClose={(what) => {
          if (what) onClose("Saved, and the leftovers are put away");
          else setOpen(false);
        }}
      />
    );
  }
  return (
    <div
      role="group"
      aria-label="Any left?"
      data-testid="any-left"
      className="flex flex-row flex-wrap items-center gap-2"
    >
      <p className="text-sm font-medium">Any left?</p>
      <Button
        type="button"
        size={size}
        variant="outline"
        onClick={() => setOpen(true)}
      >
        <Refrigerator aria-hidden="true" />
        Put some away
      </Button>
      <Button
        type="button"
        size={size}
        variant="ghost"
        onClick={() => onClose()}
      >
        No
      </Button>
    </div>
  );
}
