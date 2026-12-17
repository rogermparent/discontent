"use client";

/**
 * "Get ready to cook" (65i) — on the edit page beside Add groups and Fill
 * gaps, and on the new-recipe form after an import. One `ready` job reads
 * the recipe as the form holds it and proposes what the cook view needs:
 * groups (the source page's card, else the recipe's own steps), what each
 * step uses where it stores no list, and the empty prep and cook times.
 *
 * Nothing is written: the groups go in with 62n's mark (Keep or Undo in
 * Ingredients and Steps), the times are set marked "estimated", each step's
 * uses is offered under the step (accept or dismiss), and Save — or Create —
 * is the approval. The strip says per part what was done, and what was
 * skipped and why, and what the cook view will show.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { useGroups } from "recipe-website-common/components/Form/groupsMark";
import { useReady } from "recipe-website-common/components/Form/readyMark";
import type { RecipeFormValues } from "recipe-website-common/components/Form/formContext";
import type { SourceGroups } from "recipe-website-common/util/lineGroups";
import { cookViewWords } from "recipe-website-common/util/stepGroups";
import {
  numberList,
  usesOffers,
} from "recipe-website-common/util/usesSuggestions";
import type {
  ReadyDraft,
  ReadyProposal,
} from "recipe-editor/controller/curation/readyToCook";
import { UNSTORED_KEEP_MS } from "recipe-editor/controller/jobs/unstored";
import type { JobRecord } from "recipe-editor/controller/jobs/views";
import ImportProgress, {
  type ProgressWords,
  type UnfollowedImport,
} from "./ImportProgress";
import { readyResultAction, readyStartAction } from "./readyActions";

const READY_WORDS: ProgressWords = {
  noun: "Ready to cook",
  running: "Reading the recipe for the cook view…",
  done: "Read: the changes are in the form, marked.",
};

/** What laying the proposal did in the form, part by part. */
interface Laid {
  result: ReadyProposal;
  groups: string;
  uses: string;
  times: string;
}

/** The form's values as a draft the job reads. */
function draftOf(
  values: RecipeFormValues,
  sourceGroups: SourceGroups | undefined,
): ReadyDraft {
  return {
    ...(values.source.url.trim() ? { url: values.source.url.trim() } : {}),
    name: values.name,
    ingredients: values.ingredients.map((line) => ({
      ingredient: line.ingredient,
      ...(line.type === "heading" ? { type: "heading" as const } : {}),
      ...(line.type === "heading" && line.choice
        ? { choice: line.choice }
        : {}),
    })),
    instructions: values.instructions.map((entry) =>
      "instructions" in entry
        ? {
            name: entry.name ?? "",
            ...(entry.choice ? { choice: entry.choice } : {}),
            instructions: entry.instructions.map((step) => ({
              text: step.text ?? "",
              ...(step.name ? { name: step.name } : {}),
              ...(Array.isArray(step.uses) ? { uses: [...step.uses] } : {}),
            })),
          }
        : {
            text: entry.text ?? "",
            ...(entry.name ? { name: entry.name } : {}),
            ...(Array.isArray(entry.uses) ? { uses: [...entry.uses] } : {}),
          },
    ),
    prepTime: values.prepTime || 0,
    cookTime: values.cookTime || 0,
    totalTime: values.totalTime || 0,
    ...(values.recipeYield.trim() ? { recipeYield: values.recipeYield } : {}),
    ...(sourceGroups?.how === "card"
      ? {
          sourceGroups: {
            how: "card" as const,
            by: sourceGroups.by,
            ...(sourceGroups.ingredients
              ? { ingredients: sourceGroups.ingredients }
              : {}),
            ...(sourceGroups.steps ? { steps: sourceGroups.steps } : {}),
          },
        }
      : {}),
  };
}

export default function ReadyToCook({
  atHand,
  saveLabel = "Save",
}: {
  /** The card's groups an import read (62n): no second fetch. */
  atHand?: SourceGroups;
  /** "Save", or "Create recipe" on the new-recipe form. */
  saveLabel?: string;
}) {
  const groups = useGroups();
  const ready = useReady();
  const [job, setJob] = useState<string>();
  const [settled, setSettled] = useState<string>();
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState<string>();
  const [laid, setLaid] = useState<Laid>();
  const [unfollowed, setUnfollowed] = useState<
    (UnfollowedImport & { job: string }) | undefined
  >();
  const running = !!job && settled !== job;
  /* Focus goes to the summary, else the strip, once React has committed
   * (the 55a counter-and-effect pattern), when the button goes away. */
  const sectionRef = useRef<HTMLElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    if (focusTick === 0) return;
    (summaryRef.current ?? sectionRef.current)?.focus();
  }, [focusTick]);
  const refocus = useCallback(() => setFocusTick((count) => count + 1), []);

  const lay = useCallback(
    (result: ReadyProposal) => {
      /* 1. Groups, in place, with 62n's mark. */
      let groupsWords = result.groups.said;
      if (result.groups.status === "done" && result.groups.groups) {
        const applied = groups.apply(result.groups.groups);
        if (!applied?.changed) {
          groupsWords = `${result.groups.said} Not laid: the form's lines changed while it read them — press Get ready to cook again.`;
        } else {
          groupsWords = `${result.groups.said} Keep or Undo them in Ingredients and Steps.`;
        }
      }
      /* 2 and 3. Uses offered over the lines as they are now (grouped),
       * the times set where still empty. */
      const values = ready.read();
      const offers =
        values && result.uses.answers && result.uses.model
          ? usesOffers(
              values.ingredients,
              values.instructions,
              result.uses.answers,
            )
          : undefined;
      const estimate = result.times.estimate;
      const set = ready.lay({
        ...(estimate
          ? {
              times: {
                values: estimate.values,
                basis: estimate.basis,
                model: estimate.model,
              },
            }
          : {}),
        ...(offers?.steps.length && result.uses.model
          ? { uses: { model: result.uses.model, steps: offers.steps } }
          : {}),
      });
      const offered = offers?.offered ?? [];
      const usesWords =
        result.uses.status === "done"
          ? offered.length > 0
            ? `${result.uses.model} suggests what step${offered.length === 1 ? "" : "s"} ${numberList(offered)} use${offered.length === 1 ? "s" : ""} — accept or dismiss each in Steps.`
            : `${result.uses.said} The steps changed while it read them: nothing to offer.`
          : result.uses.said;
      const timesSaid = result.times.said.replace(/\.$/, "");
      const notSet = set.dropped.length
        ? `Not set: ${set.dropped.map((drop) => drop.why).join("; ")}.`
        : "Not set: the times were typed meanwhile.";
      const timesWords =
        result.times.status === "done"
          ? set.times.length > 0
            ? `${timesSaid}. Marked "estimated" in Times.${set.dropped.length ? ` ${notSet}` : ""}`
            : `${timesSaid}. ${notSet}`
          : result.times.said;
      setLaid({
        result,
        groups: groupsWords,
        uses: usesWords,
        times: timesWords,
      });
      if (
        typeof document !== "undefined" &&
        document.activeElement === sectionRef.current
      ) {
        refocus();
      }
    },
    [groups, ready, refocus],
  );

  const settle = useCallback(
    (id: string, result: ReadyProposal | undefined, failed?: string) => {
      setSettled(id);
      if (result) lay(result);
      else if (failed) setMessage(failed);
    },
    [lay],
  );

  const onSettled = useCallback(
    (meta: JobRecord) => {
      const result =
        meta.status === "done" &&
        meta.kind === "ready" &&
        meta.result &&
        typeof meta.result === "object"
          ? (meta.result as ReadyProposal)
          : undefined;
      settle(meta.id, result, result ? undefined : meta.error?.message);
    },
    [settle],
  );

  /* A job with no record (38-Tb5): its outcome by a bounded long-poll. */
  const unfollowedJob =
    unfollowed && !unfollowed.status ? unfollowed.job : undefined;
  useEffect(() => {
    if (!unfollowedJob) return;
    const id = unfollowedJob;
    let stopped = false;
    const deadline = Date.now() + UNSTORED_KEEP_MS;
    void (async () => {
      while (!stopped) {
        let answer: Awaited<ReturnType<typeof readyResultAction>>;
        try {
          answer = await readyResultAction(id);
        } catch (error) {
          if (stopped) return;
          setUnfollowed({ job: id, status: "failed" });
          settle(id, undefined, String(error));
          return;
        }
        if (stopped) return;
        if (answer.pending && Date.now() < deadline) continue;
        setUnfollowed({
          job: id,
          status: answer.result
            ? "done"
            : answer.cancelled
              ? "cancelled"
              : "failed",
        });
        settle(
          id,
          answer.result,
          answer.cancelled
            ? undefined
            : (answer.message ?? "Stopped waiting for the proposal."),
        );
        return;
      }
    })();
    return () => {
      stopped = true;
    };
  }, [unfollowedJob, settle]);

  const start = async () => {
    setMessage(undefined);
    setLaid(undefined);
    refocus();
    const values = ready.read();
    if (!values) {
      setMessage("The form isn't ready yet — try again.");
      return;
    }
    setStarting(true);
    try {
      const started = await readyStartAction(draftOf(values, atHand));
      if (!started.job) {
        setMessage(started.message ?? "Get ready to cook did not start.");
        return;
      }
      setUnfollowed(
        started.stored === false ? { job: started.job } : undefined,
      );
      setJob(started.job);
    } finally {
      setStarting(false);
    }
  };

  const undo = () => {
    const groupsMarked = !!(
      groups.mark?.ingredients || groups.mark?.instructions
    );
    const undoneGroups = groupsMarked ? groups.undo() : undefined;
    const undoneTimes = ready.undo();
    setLaid(undefined);
    setMessage(
      [
        "Undone:",
        undoneGroups?.parts.length ? "the groups are out again," : undefined,
        undoneTimes.times.length
          ? "the estimated times are cleared,"
          : undefined,
        "and the suggested uses are withdrawn.",
        "Step uses you accepted, and groups you kept, stay.",
      ]
        .filter(Boolean)
        .join(" "),
    );
    refocus();
  };

  const showButton = !running && !laid;
  const result = laid?.result;

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label="Get ready to cook"
      className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3 sm:px-5"
      data-testid="ready-to-cook"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">
          Readies the recipe for the cook view: groups from the page&apos;s
          recipe card, or read from its own steps; what each step uses; the prep
          and cook times it lacks. Every change is marked, and nothing is saved
          until {saveLabel}.
        </p>
        {showButton ? (
          <Button
            type="button"
            variant="outline"
            className="h-11 shrink-0 px-4 sm:h-9"
            disabled={starting || !ready.ready}
            onClick={start}
          >
            Get ready to cook
          </Button>
        ) : null}
      </div>

      {job ? (
        <ImportProgress
          key={job}
          job={job}
          words={READY_WORDS}
          onSettled={settled === job ? undefined : onSettled}
          unfollowed={
            unfollowed?.job === job
              ? { ...(unfollowed.status ? { status: unfollowed.status } : {}) }
              : undefined
          }
        />
      ) : null}

      {/* The strip's one live region, mounted from the start. */}
      <p
        role="status"
        className={message ? "text-sm" : "sr-only"}
        data-testid="ready-message"
      >
        {message}
      </p>

      {laid && result ? (
        <div
          ref={summaryRef}
          tabIndex={-1}
          aria-label="Ready to cook: what changed"
          className="flex flex-wrap items-start gap-x-4 gap-y-2 rounded-r-md border-l-2 border-warning bg-muted px-3 py-2.5"
          data-testid="ready-summary"
        >
          <dl className="grid min-w-0 flex-1 basis-64 grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="font-semibold">Groups</dt>
            <dd data-testid="ready-groups">{laid.groups}</dd>
            <dt className="font-semibold">Step uses</dt>
            <dd data-testid="ready-uses">{laid.uses}</dd>
            <dt className="font-semibold">Times</dt>
            <dd data-testid="ready-times">{laid.times}</dd>
            <dt className="font-semibold">Cook view</dt>
            <dd data-testid="ready-cook-view">
              Now {cookViewWords(result.cookView.before)}; with every change
              kept, {cookViewWords(result.cookView.after)}.
            </dd>
          </dl>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9 max-sm:h-11"
            aria-label="Undo Get ready to cook"
            onClick={undo}
          >
            Undo
          </Button>
        </div>
      ) : null}

      {result?.warnings?.length ? (
        <ul
          className="flex flex-col gap-1 text-sm text-muted-foreground"
          data-testid="ready-notes"
        >
          {result.warnings.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
