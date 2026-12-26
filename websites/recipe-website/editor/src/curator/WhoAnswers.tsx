"use client";

import { useId, useState } from "react";
import { ChevronDownIcon } from "lucide-react";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { cn } from "@discontent/component-library/lib/utils";
import type {
  CuratorModelOption,
  CuratorSetup,
} from "recipe-editor/controller/agent/curator";
import { dollarText } from "recipe-editor/controller/llm/cost";
import { ModelChoice } from "./ModelChoice";

/** "free", or what a run has cost here at most: "up to $0.31". */
export function shortCost(option: CuratorModelOption): string {
  if (option.api !== "anthropic") return "free";
  return option.costRange
    ? `runs here cost up to ${dollarText(option.costRange.max)}`
    : "priced per ask";
}

/**
 * Who answers, in one line under the box ("Just ask", 2026-12-25), with the
 * choice (48b) and Claude's newer web tools (46d) behind it: they are set
 * once in a while, and stood between the box and its button.
 */
export function WhoAnswers({
  setup,
  model,
  setModel,
  newerWebTools,
  setNewerWebTools,
}: {
  setup: CuratorSetup;
  model: CuratorModelOption["id"] | undefined;
  setModel: (id: CuratorModelOption["id"]) => void;
  newerWebTools: boolean;
  setNewerWebTools: (value: boolean) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const chosen =
    setup.models?.find((option) => option.id === model) ?? setup.models?.[0];
  const newer = chosen ? chosen.newerWebTools : setup.newerWebTools;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-choices`}
        onClick={() => setOpen((now) => !now)}
        data-testid="curator-who"
        className="inline-flex min-h-11 max-w-full items-center gap-1.5 self-start rounded-md text-left text-sm text-muted-foreground hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="min-w-0">
          Answered by {chosen?.words ?? setup.model}
          {chosen ? `, ${shortCost(chosen)}` : ""}
        </span>
        <ChevronDownIcon
          aria-hidden
          className={cn(
            "size-4 shrink-0 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      <div
        id={`${id}-choices`}
        hidden={!open}
        className={open ? "flex flex-col gap-3" : undefined}
      >
        <ModelChoice setup={setup} value={model} onChange={setModel} />
        {newer && (
          <div
            className="flex items-start gap-2"
            data-testid="curator-newer-web-tools"
          >
            <Checkbox
              id={`${id}-newer`}
              className="mt-0.5"
              checked={newerWebTools}
              onCheckedChange={(value) => setNewerWebTools(value === true)}
              aria-describedby={`${id}-newer-hint`}
            />
            <div className="flex flex-col gap-0.5">
              <label htmlFor={`${id}-newer`} className="text-sm">
                Use newer web tools
              </label>
              <p
                id={`${id}-newer-hint`}
                className="text-xs text-muted-foreground"
              >
                Claude&apos;s web search with dynamic filtering: fewer tokens on
                a search-heavy ask. Its follow-ups keep it.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
