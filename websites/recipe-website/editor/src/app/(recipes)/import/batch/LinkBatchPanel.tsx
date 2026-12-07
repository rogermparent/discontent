"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import type { LinkBatchItem } from "recipe-editor/controller/curation/linkBatchStore";
import type { LinkBatchView } from "recipe-editor/controller/linkBatch";
import {
  LINK_STATE_WORDS,
  batchStatusWords,
  countLine,
  linkLabel,
  orderedLinks,
} from "recipe-editor/controller/linkBatchWords";
import {
  readLinkBatchAction,
  resumeLinkBatchAction,
  retryLinkAction,
  skipLinkAction,
  stopLinkBatchAction,
} from "./actions";

/** How often the page reads the batch while it runs. */
export const LINK_BATCH_POLL_MS = 2_000;

/** A chip's tone by state: tokens only (no raw colours). */
const STATE_TONE: Record<LinkBatchItem["state"], string> = {
  "needs-you": "border-warning bg-warning/15 text-foreground",
  failed: "border-destructive/60 text-destructive",
  importing: "border-primary/55 bg-accent text-accent-foreground",
  waiting: "border-border text-muted-foreground",
  imported: "border-success/60 text-success",
  existing: "border-border text-muted-foreground",
  skipped: "border-border text-muted-foreground",
};

/** Where a held link opens: the form with its reading, else its URL. */
function formHref(batch: string, item: LinkBatchItem): string {
  return item.draft
    ? `/new-recipe?batch=${batch}&link=${item.n}`
    : `/new-recipe?import=${encodeURIComponent(item.url)}`;
}

/**
 * 62m: one batch of links as it stands, read back from the server — each
 * link Waiting → Importing… → Imported / Needs you / Failed / Already here
 * / Skipped, "Needs you" first with why and Open in the form, a count line
 * in one polite live region (not every row speaking), Stop and Resume.
 * Read every 2 s while it runs; on load and when the tab is shown again it
 * also asks whether a held link was saved from the form since.
 */
export function LinkBatchPanel({ initial }: { initial: LinkBatchView }) {
  const [batch, setBatch] = useState(initial);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const live = batch.status === "running" || batch.status === "stopping";
  const reading = useRef(false);

  const read = useCallback(
    async (recheck: boolean) => {
      if (reading.current) return;
      reading.current = true;
      try {
        const answer = await readLinkBatchAction(initial.id, { recheck });
        if ("error" in answer) setError(answer.error.message);
        else {
          setError(undefined);
          setBatch(answer.batch);
        }
      } catch {
        /* A failed read keeps what is shown; the next one tries again. */
      } finally {
        reading.current = false;
      }
    },
    [initial.id],
  );

  /* While it runs: read every 2 s. */
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => void read(false), LINK_BATCH_POLL_MS);
    return () => clearInterval(timer);
  }, [live, read]);

  /* Shown again (back from the form): a held link may be saved now. */
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden) void read(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
    };
  }, [read]);

  const act = async (
    what: string,
    run: () => Promise<
      { batch: LinkBatchView } | { error: { message: string } }
    >,
  ) => {
    setBusy(what);
    try {
      const answer = await run();
      if ("error" in answer) setError(answer.error.message);
      else {
        setError(undefined);
        setBatch(answer.batch);
      }
    } finally {
      setBusy(undefined);
    }
  };

  const { counts } = batch;
  const rows = orderedLinks(batch.items);

  return (
    <div className="flex flex-col gap-4" data-testid="link-batch">
      <div className="flex flex-col gap-1">
        {/* One summary line speaks, politely; the rows do not (62m a11y). */}
        <p
          role="status"
          aria-live="polite"
          className="font-display text-lg font-semibold"
          data-testid="link-batch-counts"
        >
          {countLine(counts)}
        </p>
        <p
          className="text-sm text-muted-foreground"
          data-testid="link-batch-status"
          data-status={batch.status}
        >
          {batchStatusWords(batch.status, counts)}
          {batch.note ? ` ${batch.note}` : ""}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {batch.status === "running" ? (
          <Button
            type="button"
            variant="outline"
            disabled={!!busy}
            onClick={() =>
              void act("stop", () => stopLinkBatchAction(batch.id))
            }
          >
            Stop
          </Button>
        ) : null}
        {batch.status === "stopped" && counts.waiting > 0 ? (
          <Button
            type="button"
            disabled={!!busy}
            onClick={() =>
              void act("resume", () => resumeLinkBatchAction(batch.id))
            }
          >
            Resume
          </Button>
        ) : null}
        {batch.job ? (
          <Link
            href={`/jobs/${batch.job}`}
            className="inline-flex h-9 items-center text-sm underline"
          >
            The job now
          </Link>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {batch.warnings?.length ? (
        <p className="text-xs text-muted-foreground">
          {batch.warnings.join(" ")}
        </p>
      ) : null}

      <ol className="flex flex-col gap-2" data-testid="link-batch-rows">
        {rows.map((item) => {
          /* Review 7: each action's name says which link (its words first,
           * so the visible label stays in the name, 2.5.3). */
          const which = `link ${item.n}, ${item.name ?? linkLabel(item.url)}`;
          return (
            <li
              key={item.n}
              data-state={item.state}
              data-testid="link-batch-row"
              className={cn(
                "flex flex-col gap-1.5 rounded-lg border bg-card px-3 py-2.5",
                item.state === "needs-you"
                  ? "border-l-4 border-warning"
                  : item.state === "failed"
                    ? "border-l-4 border-destructive/60"
                    : "border-border",
              )}
            >
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 font-mono text-xs font-medium",
                    STATE_TONE[item.state],
                  )}
                >
                  {LINK_STATE_WORDS[item.state]}
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {item.n}.
                </span>
                <span className="min-w-0 font-medium break-words">
                  {item.name ?? linkLabel(item.url)}
                </span>
              </div>
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 truncate text-xs text-muted-foreground underline"
              >
                {item.url}
              </a>
              <RowDetail item={item} />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                {item.state === "needs-you" ? (
                  <Link
                    href={formHref(batch.id, item)}
                    aria-label={`Open in the form: ${which}`}
                    className="inline-flex h-8 items-center rounded-md border border-input bg-background px-2.5 font-medium shadow-xs hover:bg-accent"
                  >
                    Open in the form
                  </Link>
                ) : null}
                {(item.state === "imported" || item.state === "existing") &&
                item.slug ? (
                  <Link href={`/recipe/${item.slug}`} className="underline">
                    Open {item.slug}
                  </Link>
                ) : null}
                {item.state === "failed" || item.state === "skipped" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!!busy}
                    aria-label={`Retry ${which}`}
                    onClick={() =>
                      void act(`retry-${item.n}`, () =>
                        retryLinkAction(batch.id, item.n),
                      )
                    }
                  >
                    Retry
                  </Button>
                ) : null}
                {item.state === "needs-you" ||
                item.state === "failed" ||
                item.state === "waiting" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={!!busy}
                    aria-label={`Skip ${which}`}
                    onClick={() =>
                      void act(`skip-${item.n}`, () =>
                        skipLinkAction(batch.id, item.n),
                      )
                    }
                  >
                    Skip
                  </Button>
                ) : null}
                {item.job ? (
                  <Link
                    href={`/jobs/${item.job}`}
                    aria-label={`Job for ${which}`}
                    className="inline-flex min-h-6 min-w-6 items-center text-xs text-muted-foreground underline"
                  >
                    Job
                  </Link>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Why a row is as it is: the hold's reason, the error, the skip. */
function RowDetail({ item }: { item: LinkBatchItem }) {
  if (item.state === "needs-you" && item.needs) {
    return (
      <p className="text-sm" data-testid="link-batch-reason">
        {item.needs.reason}
        {item.needs.have ? (
          <>
            {" "}
            <Link
              href={`/recipe/${item.needs.have.slug}`}
              className="underline"
            >
              See {item.needs.have.name}
            </Link>
          </>
        ) : null}
      </p>
    );
  }
  if (item.state === "failed" && item.error) {
    return (
      <p className="text-sm text-destructive" data-testid="link-batch-reason">
        {item.error.message}
      </p>
    );
  }
  if (item.state === "skipped" && item.reason) {
    return (
      <p
        className="text-sm text-muted-foreground"
        data-testid="link-batch-reason"
      >
        {item.reason}
      </p>
    );
  }
  if (item.state === "imported" && item.by === "form") {
    /* Review 5: a page of several recipes settles on the first saved;
     * the others are imported from its link in the form. */
    return (
      <p className="text-sm text-muted-foreground">
        Saved from the form.
        {item.needs?.code === "several" ? (
          <>
            {" "}
            The page holds more recipes than this one —{" "}
            <Link
              href={`/new-recipe?import=${encodeURIComponent(item.url)}`}
              className="underline"
            >
              import another from it
            </Link>
            .
          </>
        ) : null}
      </p>
    );
  }
  return null;
}
