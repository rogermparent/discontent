"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import type { CuratorReviewClose } from "recipe-editor/controller/agent/review";
import type { postReview } from "./ReviewPanel";
import { queuedWords } from "./queuedWords";

type Decision = Parameters<typeof postReview>[1][number];

/**
 * "Import it anyway" on a page the run set aside as close to one of yours
 * (Roger, 2026-12-30): one press imports it, queued as every other Import on
 * the page is, and the card says how it stands from then on. "Add the site's
 * name" shows the whole name it would be saved under; it starts ticked only
 * where the two would share a name or a page address. Either way it is saved
 * at an address of its own, never over yours.
 */
export function ImportAnyway({
  name,
  url,
  anyway,
  disabled = false,
  onDecide,
}: {
  name: string;
  url: string;
  /** Its row in the review; unset until the review is read. */
  anyway?: CuratorReviewClose;
  disabled?: boolean;
  /** Sends the decision; answers why it was refused, if it was. */
  onDecide: (decision: Decision) => Promise<string | undefined>;
}) {
  const boxId = useId();
  const [picked, setPicked] = useState<boolean>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  /* Read at once, so a double tap sends one import (a render comes later). */
  const sent = useRef(false);
  const lineRef = useRef<HTMLParagraphElement>(null);
  const call = anyway?.call;
  const offer = anyway?.offer;
  const state = call?.state ?? "pending";
  const open = state === "pending" || state === "failed";
  /* The button goes with its press: focus moves to what the card says. */
  const pressed = useRef(false);
  useEffect(() => {
    if (open || !pressed.current) return;
    pressed.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) lineRef.current?.focus();
  }, [open]);

  const withSite =
    picked ??
    (state === "failed" ? !!anyway?.savedName : (offer?.clash ?? false));
  const onlyNamed = !!offer && offer.plain.name === offer.named.name;
  const place = offer && (withSite ? offer.named : offer.plain);
  const press = async () => {
    if (!call || !place || sent.current) return;
    sent.current = true;
    pressed.current = true;
    setSending(true);
    setError(undefined);
    const refused = await onDecide({
      call: call.id,
      apply: true,
      queue: true,
      siteName: withSite,
      slug: place.slug,
      ...(state === "failed" ? { retry: true } : {}),
    });
    sent.current = false;
    setSending(false);
    if (refused) setError(refused);
  };

  if (anyway?.existing && open) {
    return (
      <p className="text-sm" data-testid="import-anyway-state">
        <span className="font-semibold">Already yours: </span>
        <Link
          href={`/recipe/${anyway.existing.slug}`}
          className="underline underline-offset-2"
        >
          {anyway.existing.name}
        </Link>
        .
      </p>
    );
  }
  return (
    <div
      className="flex min-w-0 flex-col gap-1"
      data-testid="import-anyway"
      data-state={state}
    >
      <p
        ref={lineRef}
        tabIndex={-1}
        aria-live="polite"
        data-testid="import-anyway-state"
        className="text-sm empty:hidden [overflow-wrap:anywhere]"
      >
        {state === "queued" && call ? (
          <>
            <span className="font-semibold">{queuedWords(call)}</span>
            {anyway?.savedName ? ` To be saved as “${anyway.savedName}”.` : ""}
          </>
        ) : state === "applied" ? (
          <>
            <span className="font-semibold">
              Imported
              {anyway?.savedName ? ` as “${anyway.savedName}”` : ""}.
            </span>{" "}
            {call?.appliedSlug && (
              <Link
                href={`/recipe/${call.appliedSlug}`}
                className="underline underline-offset-2"
              >
                Open it
                <span className="sr-only">: {anyway?.savedName ?? name}</span>
              </Link>
            )}
          </>
        ) : state === "failed" ? (
          <>
            <span className="font-semibold">Failed</span>
            {call?.error ? `: ${call.error}` : ""}
          </>
        ) : state === "expired" ? (
          "Its run is gone, so it can't be imported from here."
        ) : null}
      </p>
      {error && (
        <p
          role="alert"
          className="border-l-2 border-destructive pl-2 text-sm [overflow-wrap:anywhere]"
        >
          {error}
        </p>
      )}
      {open && (
        <>
          {offer && (
            <div className="flex min-w-0 items-start gap-2.5">
              <Checkbox
                id={boxId}
                checked={withSite}
                disabled={disabled || sending || onlyNamed}
                onCheckedChange={(value) => setPicked(value === true)}
                className="mt-2.5 size-6"
              />
              <label
                htmlFor={boxId}
                className="flex min-h-11 min-w-0 flex-col justify-center py-1 text-sm"
              >
                Add the site&apos;s name
                <span className="text-muted-foreground [overflow-wrap:anywhere]">
                  {offer.named.name}
                </span>
              </label>
            </div>
          )}
          {offer?.plain.taken && !withSite && (
            <p
              className="text-sm text-muted-foreground [overflow-wrap:anywhere]"
              data-testid="import-anyway-address"
            >
              Yours stays as it is. This one is saved at its own address, “
              {offer.plain.slug}”.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 sm:min-h-9"
              disabled={disabled || sending || !place}
              onClick={() => void press()}
            >
              {sending
                ? "Queuing…"
                : state === "failed"
                  ? "Try again"
                  : "Import it anyway"}
              <span className="sr-only">: {name}</span>
            </Button>
            {state === "failed" && (
              /* A page the import can't read alone (several recipes, a
               * partial one) is finished in the form. */
              <Link
                href={`/new-recipe?import=${encodeURIComponent(url)}`}
                className="inline-flex min-h-11 items-center text-sm underline underline-offset-2 sm:min-h-9"
              >
                Open it in the form
                <span className="sr-only">: {name}</span>
              </Link>
            )}
          </div>
        </>
      )}
    </div>
  );
}
