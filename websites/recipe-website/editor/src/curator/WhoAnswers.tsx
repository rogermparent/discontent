"use client";

import Link from "next/link";
import type {
  CuratorModelOption,
  CuratorSetup,
} from "recipe-editor/controller/agent/curator";
import { dollarText } from "recipe-editor/controller/llm/cost";
import { WHO_ANSWERS_HREF, type WhoAnswersNow } from "./whoIsSet";

/** "free", or what a run has cost here at most: "up to $0.31". */
export function shortCost(option: CuratorModelOption): string {
  if (option.api !== "anthropic") return "free";
  return option.costRange
    ? `runs here cost up to ${dollarText(option.costRange.max)}`
    : "priced per ask";
}

/**
 * Who answers, said in one small line under the box, with the way to change
 * it. It is a setting, never a step of an ask (2026-12-26, Roger: "more
 * persistent background configuration than a per job selection").
 */
export function WhoAnswers({
  setup,
  who,
}: {
  setup: CuratorSetup;
  who: WhoAnswersNow;
}) {
  const { option, newerWebTools, problem } = who;
  return (
    <p
      data-testid="curator-who"
      {...(problem ? { role: "alert" } : {})}
      className={
        problem
          ? "border-l-2 border-destructive pl-2 text-sm"
          : "text-xs text-muted-foreground"
      }
    >
      {problem ??
        `Answered by ${option?.words ?? setup.model}${newerWebTools ? " with the newer web tools" : ""}${option ? `, ${shortCost(option)}` : ""}.`}{" "}
      <Link
        href={WHO_ANSWERS_HREF}
        prefetch={false}
        className="inline-block py-1.5 font-medium text-foreground underline underline-offset-4"
      >
        Change in Settings
      </Link>
    </p>
  );
}
