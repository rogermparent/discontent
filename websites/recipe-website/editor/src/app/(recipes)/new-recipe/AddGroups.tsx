"use client";

/**
 * "Add groups from the source" (62n) — on the new-recipe form where an
 * import's result shows (Roger: "I'm actually on the create page because
 * I'm importing"), and on the edit page beside Fill gaps.
 *
 * The groups an import already read from the page's card ride with its
 * reading (`sourceGroups`): those are laid at once, with no second fetch.
 * Otherwise a `fill-groups` job reads the source page again — its card by
 * code, else the model groups the form's own lines from the page's text —
 * followed by the live panel, and its groups are laid over the lines the
 * form holds when it ends. Either way only headings go in (no line is
 * reworded, added or dropped), each list is marked in its section with
 * Keep and Undo, and nothing is saved until Save (or Create).
 */
import { useCallback, useEffect, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { hostnameLabel } from "recipe-website-common/util/hostnameLabel";
import {
  groupsByWords,
  useGroups,
} from "recipe-website-common/components/Form/groupsMark";
import type {
  AppliedGroups,
  GroupedPart,
  SourceGroups,
} from "recipe-website-common/util/lineGroups";
import type { FillGroupsResult } from "recipe-editor/controller/curation/fillGroups";
import { UNSTORED_KEEP_MS } from "recipe-editor/controller/jobs/unstored";
import type { JobRecord } from "recipe-editor/controller/jobs/views";
import ImportProgress, {
  type ProgressWords,
  type UnfollowedImport,
} from "./ImportProgress";
import { groupsResultAction, groupsStartAction } from "./groupsActions";

const GROUPS_WORDS: ProgressWords = {
  noun: "Groups",
  running: "Reading the source for its groups…",
  done: "Read: the groups are in the form, marked.",
};

/** Why a list got no headings, in a sentence. */
function why(part: "ingredients" | "steps", grouped: GroupedPart<unknown>) {
  switch (grouped.status) {
    case "already":
      return `The ${part} are already grouped.`;
    case "none":
      return `The source doesn't group its ${part}.`;
    case "no-match":
      return `The source's ${part} groups don't match these lines (${grouped.placed} of ${grouped.total} matched).`;
    case "empty":
      return undefined;
    default:
      return undefined;
  }
}

type Outcome = { groups: SourceGroups; applied: AppliedGroups };

export default function AddGroups({
  sourceUrl,
  atHand,
  model,
  saveLabel = "Save",
}: {
  /** The recipe's source page. */
  sourceUrl: string;
  /** The groups the import read from the page's card (no fetch). */
  atHand?: SourceGroups;
  /** Who groups the lines when the card has none (none: only the card). */
  model?: string;
  /** "Save", or "Create recipe" on the new-recipe form. */
  saveLabel?: string;
}) {
  const groups = useGroups();
  const [job, setJob] = useState<string>();
  const [settled, setSettled] = useState<string>();
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState<string>();
  const [notes, setNotes] = useState<string[]>([]);
  const [outcome, setOutcome] = useState<Outcome>();
  const [unfollowed, setUnfollowed] = useState<
    (UnfollowedImport & { job: string }) | undefined
  >();
  const running = !!job && settled !== job;
  const host = hostnameLabel(sourceUrl) ?? sourceUrl;

  const lay = useCallback(
    (read: SourceGroups | undefined, result?: FillGroupsResult) => {
      setNotes(result?.warnings ?? []);
      if (!read) {
        const reasons = result
          ? [why("ingredients", result.ingredients), why("steps", result.steps)]
          : [];
        setMessage(
          reasons.filter(Boolean).join(" ") ||
            "The source gives no groups for these lines.",
        );
        return;
      }
      const applied = groups.apply(read);
      if (!applied) {
        setMessage("The form isn't ready yet — try again.");
        return;
      }
      if (!applied.changed) {
        setMessage(
          [why("ingredients", applied.ingredients), why("steps", applied.steps)]
            .filter(Boolean)
            .join(" ") || "Nothing to group.",
        );
        return;
      }
      setOutcome({ groups: read, applied });
    },
    [groups],
  );

  const settle = useCallback(
    (id: string, result: FillGroupsResult | undefined, failed?: string) => {
      setSettled(id);
      if (result) lay(result.groups, result);
      else if (failed) setMessage(failed);
    },
    [lay],
  );

  const onSettled = useCallback(
    (meta: JobRecord) => {
      const result =
        meta.status === "done" &&
        meta.kind === "fill-groups" &&
        meta.result &&
        typeof meta.result === "object"
          ? (meta.result as FillGroupsResult)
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
        let answer: Awaited<ReturnType<typeof groupsResultAction>>;
        try {
          answer = await groupsResultAction(id);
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
            : (answer.message ?? "Stopped waiting for the groups."),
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
    setNotes([]);
    setOutcome(undefined);
    if (atHand) {
      lay(atHand);
      return;
    }
    const lists = groups.read();
    if (!lists) {
      setMessage("The form isn't ready yet — try again.");
      return;
    }
    setStarting(true);
    try {
      const started = await groupsStartAction({ url: sourceUrl, ...lists });
      if (!started.job) {
        setMessage(started.message ?? "The groups were not read.");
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
    groups.undo();
    setOutcome(undefined);
    setMessage("Undone: the groups are out again.");
  };

  const showButton = !running && !outcome;
  const applied = outcome?.applied;
  const parts = applied
    ? (
        [
          ["ingredients", applied.ingredients],
          ["steps", applied.steps],
        ] as const
      ).filter(([, part]) => part.status === "grouped")
    : [];
  const unmatched = applied
    ? [...applied.ingredients.unmatched, ...applied.steps.unmatched]
    : [];
  const moved = !!applied && (applied.ingredients.moved || applied.steps.moved);

  return (
    <section
      aria-label="Add groups from the source"
      className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3 sm:px-5"
      data-testid="add-groups"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">
          {atHand ? (
            <>
              <span className="text-foreground">
                {groupsByWords(atHand).replace(/^the/, "The")} groups this
                recipe:
              </span>{" "}
              {[...(atHand.ingredients ?? []), ...(atHand.steps ?? [])]
                .flatMap((section) => (section.name ? [section.name] : []))
                .join(", ")}
              . Headings go in around the lines — none is changed — and nothing
              is saved until {saveLabel}.
            </>
          ) : (
            <>
              Reads{" "}
              <a
                href={sourceUrl}
                className="underline underline-offset-2"
                target="_blank"
                rel="noreferrer"
              >
                {host}
              </a>{" "}
              for the ingredient and step groups its recipe card shows
              {model
                ? `; with no card to read, ${model} groups these lines from the page's text`
                : ""}
              . Headings go in around the lines — none is changed — and nothing
              is saved until {saveLabel}.
            </>
          )}
        </p>
        {showButton ? (
          <Button
            type="button"
            variant="outline"
            className="h-11 shrink-0 px-4 sm:h-9"
            disabled={starting || !groups.ready}
            onClick={start}
          >
            Add groups from the source
          </Button>
        ) : null}
      </div>

      {job ? (
        <ImportProgress
          key={job}
          job={job}
          words={GROUPS_WORDS}
          onSettled={settled === job ? undefined : onSettled}
          unfollowed={
            unfollowed?.job === job
              ? { ...(unfollowed.status ? { status: unfollowed.status } : {}) }
              : undefined
          }
        />
      ) : null}

      {message ? (
        <p role="status" className="text-sm" data-testid="add-groups-message">
          {message}
        </p>
      ) : null}

      {outcome && applied ? (
        <div
          role="status"
          className="flex flex-wrap items-start gap-x-4 gap-y-2 rounded-r-md border-l-2 border-warning bg-muted px-3 py-2.5"
          data-testid="add-groups-summary"
        >
          <div className="min-w-0 flex-1 basis-64 text-sm">
            <p>
              <b className="font-semibold">
                {outcome.groups.how === "card"
                  ? `Groups from ${groupsByWords(outcome.groups)}:`
                  : `Grouped by ${outcome.groups.by} from the page's text:`}
              </b>{" "}
              {parts
                .map(([name, part]) => `${name} — ${part.headings.join(", ")}`)
                .join("; ")}
              .
            </p>
            {unmatched.length > 0 ? (
              <p data-testid="add-groups-unmatched">
                Not on the page, so{" "}
                {moved ? "after the last group" : "left where they were"}:{" "}
                {unmatched.join("; ")}.
              </p>
            ) : null}
            {moved ? (
              <p>
                The lines were moved under their groups: their order here
                differed from the page&apos;s.
              </p>
            ) : null}
            <p className="text-muted-foreground">
              Marked in Ingredients and Steps — Keep or Undo there, then{" "}
              {saveLabel}.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9"
            onClick={undo}
          >
            Undo
          </Button>
        </div>
      ) : null}

      {notes.length > 0 ? (
        <ul
          className="flex flex-col gap-1 text-sm text-muted-foreground"
          data-testid="add-groups-notes"
        >
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
