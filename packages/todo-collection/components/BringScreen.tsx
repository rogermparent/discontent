"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { planBring } from "../controller/bringPlan";
import type { Now, TodoButtons } from "../controller/types";
import { readListHash } from "../listLink";

const onHash = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

/**
 * A list another app sent as a link, and what taking it in will do. It is all in
 * the address after the `#`, so nothing is added until a person says so.
 */
export function BringScreen({
  now,
  buttons,
}: {
  now: Now;
  buttons: TodoButtons;
}) {
  const router = useRouter();
  const hash = useSyncExternalStore(
    onHash,
    () => window.location.hash,
    () => undefined,
  );
  const sent = useMemo(() => readListHash(hash ?? ""), [hash]);
  const plan = useMemo(() => planBring(sent, now), [sent, now]);
  const [untick, setUntick] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  if (hash === undefined) return null;

  const ticked = plan.reduce((sum, list) => sum + list.ticked.length, 0);
  const known = plan.some(({ here }) => here);
  const take = async () => {
    setBusy(true);
    const outcome = await buttons
      .bringList({ title: sent.title, sections: sent.sections }, untick)
      .catch(() => ({
        error: "The app can’t be reached, so nothing was saved.",
      }));
    if ("error" in outcome) {
      setProblem(outcome.error);
      setBusy(false);
    } else {
      /* In its place, so Back doesn't take the same list in again. */
      router.replace(outcome.id ?? "/");
    }
  };

  /* One list has no heading of its own, so what is under it moves up. */
  const under = plan.length > 1 ? "h3" : "h2";

  return (
    <>
      <header className="space-y-1">
        <h1 className="text-2xl leading-tight font-extrabold break-words">
          {plan.length === 0
            ? "No list in this link"
            : sent.title || "A list for you"}
        </h1>
        <p className="text-muted-foreground">
          {plan.length === 0
            ? "It may have been cut short on its way. Send it again."
            : known
              ? "Here already, so this brings it up to date."
              : "Nothing is added until you say so."}
        </p>
        {plan.length > 0 && sent.missing > 0 && (
          <p className="font-semibold">
            The link was cut short, so some lines may be missing.
          </p>
        )}
      </header>
      {problem && (
        <p role="alert" className="text-destructive font-semibold">
          {problem}
        </p>
      )}

      <main className="flex-1 space-y-6">
        {plan.map(({ name, here, add, same, ticked: had, gone }) => (
          <section key={name} aria-label={name}>
            {plan.length > 1 && (
              <h2 className="text-lg font-bold break-words">{name}</h2>
            )}
            <Lines
              says={here ? "New" : undefined}
              under={under}
              lines={add.map(({ title, note }) => ({ title, note }))}
            />
            <Lines
              says="Comes off, not on it any more"
              under={under}
              lines={gone}
            />
            <Lines says="Ticked here already" under={under} lines={had} />
            {same.length > 0 && (
              <p className="text-muted-foreground mt-3">
                {same.length} already on it.
              </p>
            )}
          </section>
        ))}
      </main>

      <footer className="bg-background sticky bottom-0 -mx-4 space-y-2 border-t px-4 pt-3 pb-4">
        {ticked > 0 && (
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <Checkbox
              className="size-6 rounded-md [&_svg]:size-5"
              checked={untick}
              onCheckedChange={(checked) => setUntick(checked === true)}
            />
            Untick the {ticked} ticked here already
          </label>
        )}
        {plan.length > 0 && (
          <Button
            type="button"
            className="h-11 w-full text-base"
            disabled={busy}
            onClick={() => void take()}
          >
            {known ? "Bring it up to date" : "Add to my lists"}
          </Button>
        )}
        <Button asChild variant="outline" className="h-11 w-full text-base">
          <Link href="/">{plan.length > 0 ? "Not now" : "My lists"}</Link>
        </Button>
      </footer>
    </>
  );
}

function Lines({
  says,
  under: Heading,
  lines,
}: {
  says?: string;
  under: "h2" | "h3";
  lines: { title: string; note?: string }[];
}) {
  if (lines.length === 0) return null;
  return (
    <>
      {says && (
        <Heading className="text-muted-foreground mt-3 text-sm font-semibold">
          {says}
        </Heading>
      )}
      <ul className="divide-y">
        {lines.map(({ title, note }, place) => (
          <li key={place} className="py-2 text-lg leading-snug break-words">
            {title}
            {note && (
              <span className="text-muted-foreground block text-sm">
                {note}
              </span>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
