"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { EmptyState } from "recipe-website-common/components/EmptyState";
import { PageHeading } from "recipe-website-common/components/PageLayout";
import type { KeptChange } from "recipe-website-common/util/awayChanges";
import { shareDestination } from "../pwa/shareTarget";
import { EditChanges } from "./EditChanges";
import { useOutbox, type Outbox } from "./OutboxProvider";
import { changeText, countText } from "./words";

function when(at: number): string {
  return new Date(at).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const ROW =
  "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-card px-4 py-2";

function Waiting({ kept, outbox }: { kept: KeptChange; outbox: Outbox }) {
  const [busy, setBusy] = useState(false);
  const { change, why, open } = kept;
  const text = changeText(change);
  const run = async (what: () => Promise<void>) => {
    setBusy(true);
    try {
      await what();
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className={ROW} data-testid="outbox-waiting">
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-medium break-words">{text}</p>
        {change.kind === "made" && change.note ? (
          <p className="text-sm break-words whitespace-pre-line text-muted-foreground">
            {change.note}
          </p>
        ) : null}
        {change.kind === "edit" ? <EditChanges edit={change} /> : null}
        <p
          className={
            why ? "text-sm text-destructive" : "text-sm text-muted-foreground"
          }
        >
          {why ?? when(kept.at)}
        </p>
      </div>
      <div className="flex gap-1">
        {why && change.kind === "share" ? (
          <Button asChild size="sm" variant="outline" className="min-h-11">
            <Link href={shareDestination(change)}>Open it</Link>
          </Button>
        ) : why && open?.startsWith("/recipe/") ? (
          <Button asChild size="sm" variant="outline" className="min-h-11">
            <Link href={open} aria-label={`Open the edit: ${text}`}>
              Open the edit
            </Link>
          </Button>
        ) : why ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11"
            disabled={busy}
            aria-label={`Try again: ${text}`}
            onClick={() => void run(() => outbox.retry(kept.id))}
          >
            Try again
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="min-h-11"
          disabled={busy}
          aria-label={`Remove: ${text}`}
          onClick={() => void run(() => outbox.remove(kept.id))}
        >
          Remove
        </Button>
      </div>
    </li>
  );
}

const SAID: Record<NonNullable<Outbox["status"]>, string> = {
  sending: "Sending them now.",
  sent: "",
  later: "The editor isn’t answering. They go when you’re home, by themselves.",
  signin: "Sign in to send them.",
  owner: "The editor has another account signed in, so they stay here.",
};

/**
 * What this device did while the editor was out of reach: what waits, what
 * the editor couldn't make and why, and how the last ones went. The page is
 * the editor's at home, and drawn by `/away` without it.
 */
export function OutboxView() {
  const outbox = useOutbox();
  const seen = useRef(outbox?.seen);
  useEffect(() => {
    seen.current = outbox?.seen;
  });
  const { waiting = [], sent = [], status, read, news = 0 } = outbox ?? {};
  useEffect(() => {
    if (news > 0) seen.current?.();
  }, [news]);
  const going = waiting.filter(({ why }) => !why);
  const stuck = waiting.filter(({ why }) => why);
  const said =
    outbox && !outbox.signedIn
      ? "Sign in to send them."
      : status && status !== "sent"
        ? SAID[status]
        : "They go by themselves when the editor answers.";
  if (!outbox || !read) return null;
  return (
    <div className="flex flex-col gap-6" data-testid="outbox-view">
      <PageHeading as="h1" className="mb-0">
        Done away from home
      </PageHeading>
      {going.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">
            {countText(going.length)} waiting
          </h2>
          <p role="status" className="text-sm text-muted-foreground">
            {said}
          </p>
          <ul className="flex flex-col gap-2">
            {going.map((kept) => (
              <Waiting key={kept.id} kept={kept} outbox={outbox} />
            ))}
          </ul>
        </section>
      )}
      {stuck.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Couldn’t be made</h2>
          <p className="text-sm text-muted-foreground">
            They stay here until you try again or remove them.
          </p>
          <ul className="flex flex-col gap-2">
            {stuck.map((kept) => (
              <Waiting key={kept.id} kept={kept} outbox={outbox} />
            ))}
          </ul>
        </section>
      )}
      {sent.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Sent</h2>
          <ul className="flex flex-col gap-2">
            {sent.map(({ id, at, said: result, href }) => (
              <li key={id} className={ROW} data-testid="outbox-sent">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="break-words">{result}</p>
                  <p className="text-sm text-muted-foreground">{when(at)}</p>
                </div>
                {href && (
                  <Button
                    asChild
                    size="sm"
                    variant="ghost"
                    className="min-h-11"
                  >
                    <Link href={href} aria-label={`Open: ${result}`}>
                      Open
                    </Link>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {waiting.length + sent.length === 0 && (
        <EmptyState
          title="Nothing is waiting"
          message="What you add, change or share while the editor is out of reach waits here."
        />
      )}
    </div>
  );
}
