"use client";

import { useState } from "react";
import Link from "next/link";
import { Refrigerator } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { putAwayLeftover } from "recipe-editor/controller/actions/leftovers";
import {
  portionsText,
  untilText,
  type LeftoverView,
} from "recipe-website-common/util/leftovers";
import { OfflineGate } from "@/pwa/OfflineGate";
import { LeftoverForm, newLeftover, useFocusBack } from "./LeftoverForm";

/**
 * What is left of this dish, under its "Made it": where it is, its last day,
 * and the way to put some away.
 */
export function RecipeLeftovers({
  recipe,
  leftovers,
  today,
}: {
  recipe: string;
  leftovers: LeftoverView[];
  today: string;
}) {
  const [start, setStart] = useState<ReturnType<typeof newLeftover>>();
  const [said, setSaid] = useState<string>();
  const button = useFocusBack(start !== undefined);
  return (
    <section
      aria-label="Leftovers"
      data-testid="recipe-leftovers"
      className="my-4 flex flex-col gap-2 print:hidden"
    >
      {leftovers.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
          {leftovers.map((entry) => (
            <li key={entry.id}>
              <Link
                href="/leftovers"
                className="text-foreground underline underline-offset-4"
              >
                {portionsText(entry.portions)} in the {entry.place}
              </Link>
              {". "}
              {untilText(entry, today)}.
            </li>
          ))}
        </ul>
      )}
      <OfflineGate reason="Offline: leftovers need the editor.">
        {start ? (
          <LeftoverForm
            start={start}
            placing
            save={({ portions, place, made, eatBy }) =>
              putAwayLeftover({
                recipe,
                portions,
                place,
                made,
                ...(eatBy ? { eatBy } : {}),
              })
            }
            onClose={(what) => {
              setStart(undefined);
              setSaid(what);
            }}
          />
        ) : (
          <div className="flex flex-row flex-wrap items-center gap-3">
            <Button
              ref={button}
              type="button"
              size="sm"
              variant="outline"
              data-testid="add-leftovers"
              onClick={() => {
                setSaid(undefined);
                setStart(newLeftover());
              }}
            >
              <Refrigerator aria-hidden="true" />
              Add leftovers
            </Button>
            <p role="status" className="text-sm text-muted-foreground">
              {said}
            </p>
          </div>
        )}
      </OfflineGate>
    </section>
  );
}
