"use client";

import {
  createContext,
  use,
  useCallback,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { cn } from "@discontent/component-library/lib/utils";
import { refreshContent } from "recipe-website-common/context/contentFreshness";

interface Saying {
  /** One change is being written: every button waits. */
  busy: boolean;
  /**
   * Run a write, say what came of it, and read the page again. `run` answers
   * the words to say, or an error.
   */
  act: (run: () => Promise<string | { error: string }>) => void;
}

const SayingContext = createContext<Saying | undefined>(undefined);

export function useSaying(): Saying {
  const saying = use(SayingContext);
  if (!saying) throw new Error("useSaying needs a <Said> above it");
  return saying;
}

const UNREACHED =
  "Couldn’t reach the editor. Check the connection and try again.";

/**
 * What the last press did, above everything on `/duplicates`. A fold turns
 * the pair's page into another one under the button that was pressed, so
 * what is said can't live beside the button.
 */
export function Said({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [said, setSaid] = useState<{ text: string; error: boolean }>();

  const act = useCallback<Saying["act"]>(
    (run) =>
      start(async () => {
        setSaid(undefined);
        let answer: string | { error: string };
        try {
          answer = await run();
        } catch {
          answer = { error: UNREACHED };
        }
        const failed = typeof answer !== "string";
        setSaid({
          text: typeof answer === "string" ? answer : answer.error,
          error: failed,
        });
        if (!failed) {
          router.refresh();
          void refreshContent();
        }
        window.scrollTo({ top: 0 });
      }),
    [router],
  );

  const saying = useMemo(() => ({ busy, act }), [busy, act]);
  return (
    <SayingContext value={saying}>
      <p
        role="status"
        data-testid="duplicates-said"
        className={cn(
          said || busy
            ? "mb-4 rounded-r-md border-l-4 bg-muted px-3 py-2 text-sm"
            : "sr-only",
          said?.error ? "border-destructive" : "border-primary",
        )}
      >
        {busy ? "Working…" : said?.text}
      </p>
      {children}
    </SayingContext>
  );
}
