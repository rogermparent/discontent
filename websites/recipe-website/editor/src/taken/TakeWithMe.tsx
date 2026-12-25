"use client";

import { useEffect, useState } from "react";
import { CircleCheck, Luggage } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import { useOffline } from "../pwa/offlineState";
import { askPersist } from "../pwa/SavedOffline";
import { leavePlan, takePlan, takenList, type TakenPlan } from "./taken";
import { useTaken } from "./useTaken";
import { asOfLabel, holdsLabel, sizeLabel, whyLabel } from "./words";

/** How a plan taken here stands, in a sentence and a smaller one. */
function Standing({ plan, slug }: { plan: TakenPlan; slug: string }) {
  if (plan.state === "taking") {
    return (
      <p role="status">
        Getting it ready
        {plan.photos > 0 && `: ${plan.done} of ${plan.photos} photos`}…
      </p>
    );
  }
  if (plan.state === "unfinished") {
    return (
      <p role="status">
        <span className="font-medium">Not all here yet.</span> {whyLabel(plan)}
      </p>
    );
  }
  return (
    <div role="status" className="flex flex-col gap-0.5">
      <p className="flex items-start gap-2">
        <CircleCheck
          aria-hidden
          className="mt-0.5 size-5 shrink-0 text-primary"
        />
        <span>
          <span className="font-medium">Ready to go:</span> {holdsLabel(plan)}.
          {!plan.list && " It isn’t on a shopping list yet."}
        </span>
      </p>
      <p
        className="pl-7 text-sm text-muted-foreground"
        data-testid={`taken-size-${slug}`}
      >
        {plan.bytes > 0 && `${sizeLabel(plan.bytes)} of photos. `}As of{" "}
        <time dateTime={new Date(plan.from).toISOString()}>
          {asOfLabel(plan.from)}
        </time>
        ; it keeps up by itself at home.
      </p>
    </div>
  );
}

/**
 * "Take it with me", under a meal plan's title: its recipes, a photo of each
 * and its shopping list, kept on this device and said to be ready only once
 * they are (`docs/taken-plans.md`). For a signed-in owner, where the app's
 * worker runs; with the editor out of reach it says what is here.
 */
export function TakeWithMe({
  slug,
  list,
}: {
  slug: string;
  /** The shopping list the plan's lines are on. */
  list?: { id: string; name: string };
}) {
  const plans = useTaken();
  const offline = useOffline();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const plan = plans?.find((each) => each.slug === slug);
  const wanted = takenList(list);

  const take = async () => {
    if (asking) return;
    setAsking(true);
    setError("");
    void askPersist();
    const answer = await takePlan(slug, wanted).catch(() => "away" as const);
    setAsking(false);
    if (answer === "away") {
      setError("The editor isn’t answering, so nothing was fetched.");
    } else if (answer === "missing") {
      setError("The editor doesn’t have this plan any more.");
    }
  };

  /* Put on a list, moved to another or taken off it, since it was taken. */
  const moved =
    !offline &&
    plan !== undefined &&
    plan.state !== "taking" &&
    wanted?.pages[1] !== plan.list?.pages[1];
  const listId = list?.id;
  const listName = list?.name;
  useEffect(() => {
    if (!moved) return;
    const now =
      listId && listName !== undefined
        ? { id: listId, name: listName }
        : undefined;
    void takePlan(slug, takenList(now)).catch(() => undefined);
  }, [moved, slug, listId, listName]);

  const shown = plans && (!offline || plan);
  return (
    <div
      data-testid="take-with-me"
      className={cn(
        "print:hidden",
        shown ? "flex max-w-xl flex-col gap-2" : "hidden",
        /* The installed app has a worker: its room is there from the start. */
        !plans && "min-h-11 [[data-app-window]_&]:block",
      )}
    >
      {shown && (
        <>
          {plan && !asking && <Standing plan={plan} slug={slug} />}
          {asking && <p role="status">Getting it ready…</p>}
          {!offline && !asking && (
            <div className="flex flex-wrap items-center gap-2">
              {plan?.state !== "taking" && (
                <Button
                  type="button"
                  variant={plan?.state === "ready" ? "ghost" : "outline"}
                  className="min-h-11"
                  onClick={() => void take()}
                >
                  {plan ? (
                    plan.state === "ready" ? (
                      "Update now"
                    ) : (
                      "Carry on"
                    )
                  ) : (
                    <>
                      <Luggage aria-hidden className="size-4" />
                      Take it with me
                    </>
                  )}
                </Button>
              )}
              {plan && (
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-11"
                  onClick={() => void leavePlan(slug)}
                >
                  {plan.state === "taking" ? "Stop" : "Remove from this device"}
                </Button>
              )}
              {!plan && (
                <span className="min-w-0 flex-1 basis-48 text-sm text-muted-foreground">
                  Keeps its recipes, their photos
                  {list ? " and its shopping list" : ""} on this device.
                </span>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  );
}
