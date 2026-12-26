"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ComponentProps } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { PutBackOutcome } from "./PutBackPanel";

/** Runs one action, says so while it does, and why when it didn't. */
export function ActionButton({
  action,
  pendingLabel,
  children,
  ...button
}: {
  action(): Promise<PutBackOutcome>;
  pendingLabel: string;
} & Omit<ComponentProps<typeof Button>, "onClick" | "type">) {
  const router = useRouter();
  const [problem, setProblem] = useState<string>();
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        {...button}
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setProblem(undefined);
            const outcome = await action().catch(() => ({
              error: "The editor didn't answer. Reload this page to see.",
            }));
            if ("error" in outcome) setProblem(outcome.error);
            router.refresh();
          })
        }
      >
        {pending ? pendingLabel : children}
      </Button>
      {problem ? (
        <p
          role="alert"
          className="border-l-2 border-destructive pl-3 text-sm [overflow-wrap:anywhere]"
        >
          {problem}
        </p>
      ) : null}
    </div>
  );
}
