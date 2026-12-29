"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { PartChange } from "./ChangeList";
import { Changes } from "./Changes";

export interface PutBackPart extends PartChange {
  /** Why this part can't be put back, when it can't. */
  unavailable?: string;
}

export type PutBackOutcome =
  | { ok: true }
  /** Something else saved it since the page was read. */
  | { changed: true }
  | { error: string };

/**
 * An earlier version against the thing as it is now: each part that differs,
 * ticked, and one button that puts the ticked ones back. For a thing that is
 * gone there is nothing to pick between, so it comes back whole.
 */
export function PutBackPanel({
  noun,
  parts,
  gone = false,
  putBack,
  doneHref,
  renderPart,
}: {
  /** "recipe", "page". */
  noun: string;
  parts: readonly PutBackPart[];
  gone?: boolean;
  putBack(parts: string[]): Promise<PutBackOutcome>;
  doneHref: string;
  /** Another look for one part: photos side by side. */
  renderPart?(part: PutBackPart): ReactNode;
}) {
  const router = useRouter();
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<{ text: string; again?: true }>();
  const [pending, startTransition] = useTransition();
  const picked = parts.filter(
    (part) => !part.unavailable && !left.has(part.key),
  );
  const nothingPicked = !gone && picked.length === 0;

  const run = () =>
    startTransition(async () => {
      setProblem(undefined);
      let outcome: PutBackOutcome;
      try {
        outcome = await putBack(picked.map(({ key }) => key));
      } catch {
        setProblem({
          text: `The editor didn't answer. Look at the ${noun}'s versions before you try again.`,
        });
        return;
      }
      if ("ok" in outcome) {
        router.push(doneHref);
      } else if ("changed" in outcome) {
        setProblem({
          text: `This ${noun} was changed since you opened this page, so nothing was put back.`,
          again: true,
        });
      } else setProblem({ text: outcome.error });
    });

  if (parts.length === 0 && !gone) {
    return <p>The {noun} already says what this version did.</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-3">
        {parts.map((part) => (
          <li
            key={part.key}
            className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3"
            data-testid={`put-back-${part.key}`}
          >
            {gone ? (
              <p className="font-semibold">{part.label}</p>
            ) : (
              <label className="flex min-h-10 items-center gap-3 font-semibold">
                <input
                  type="checkbox"
                  className="size-6 accent-primary"
                  checked={!part.unavailable && !left.has(part.key)}
                  disabled={Boolean(part.unavailable) || pending}
                  onChange={(event) => {
                    const next = new Set(left);
                    if (event.target.checked) next.delete(part.key);
                    else next.add(part.key);
                    setLeft(next);
                  }}
                />
                {part.label}
              </label>
            )}
            {part.unavailable ? (
              <p className="text-sm">{part.unavailable}</p>
            ) : null}
            {renderPart?.(part) ?? (
              <Changes before={part.before} after={part.after} />
            )}
          </li>
        ))}
      </ul>
      <p className="text-sm">
        {gone
          ? `This saves the ${noun} again, at the address it had.`
          : `This saves the ${noun} again. The version you have now stays in the list, so you can go back to it too.`}
      </p>
      {problem ? (
        <div
          role="alert"
          className="flex flex-col items-start gap-2 border-l-2 border-destructive pl-3 text-sm"
        >
          <p>{problem.text}</p>
          {problem.again ? (
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              onClick={() => {
                setProblem(undefined);
                router.refresh();
              }}
            >
              Compare again
            </Button>
          ) : null}
        </div>
      ) : null}
      <Button
        type="button"
        className="min-h-11 self-start"
        disabled={pending || nothingPicked}
        onClick={run}
      >
        {pending
          ? "Putting it back…"
          : gone || picked.length === parts.length || nothingPicked
            ? "Put it back"
            : `Put back ${picked.length} of ${parts.length} parts`}
      </Button>
    </div>
  );
}
