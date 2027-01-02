"use client";

import { useRef, useState } from "react";
import { Refrigerator } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { useAwayAdds } from "recipe-website-common/context/AwayAddsContext";
import { useOffline } from "@/pwa/offlineState";
import { LeftoverForm, newLeftover } from "./LeftoverForm";
import { useLeftoverWrite } from "./useLeftoverWrite";

/**
 * "Any left?", once a dish is logged as made: asked there and then, while the
 * pot is still out, on the recipe page and at the end of the cook view.
 */
export function AnyLeft({
  recipe,
  name,
  made,
  size,
  onClose,
}: {
  recipe: string;
  name: string;
  /** The day it was logged for. */
  made: string;
  size: "sm" | "default";
  /** `said`: what was put away, or nothing. */
  onClose: (said?: string) => void;
}) {
  const offline = useOffline();
  /* No editor, and nothing that keeps a change until there is. */
  const shut = useAwayAdds() === undefined && offline;
  const write = useLeftoverWrite();
  const kept = useRef<string>(undefined);
  const [open, setOpen] = useState(false);
  if (shut) return null;
  if (open) {
    return (
      <LeftoverForm
        start={{ ...newLeftover(), made }}
        placing
        save={async ({ portions, place, made: day, eatBy }) => {
          const answer = await write(name, {
            act: "put",
            entry: {
              recipe,
              portions,
              place,
              made: day,
              ...(eatBy ? { eatBy } : {}),
            },
          });
          kept.current = answer.kept;
          return answer;
        }}
        onClose={(what) => {
          if (what) {
            onClose(kept.current ?? "Saved, and the leftovers are put away");
          } else setOpen(false);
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
