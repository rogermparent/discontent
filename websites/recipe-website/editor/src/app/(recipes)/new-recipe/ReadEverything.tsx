"use client";

/**
 * "Read everything with AI", first on the edit page and after an import: one
 * press starts one `read-all` job over the recipe as the form holds it, and
 * its answer opens as one review (`ReadAllReview`) with a before and after
 * for each part and one button that takes them all and saves
 * (`docs/read-everything.md`). It replaced seven actions with an Accept each;
 * those are still there, folded, for one part at a time.
 *
 * The review is worked out over what the form holds when it is opened, and
 * again when it is accepted, so nothing typed since is written over.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { RecipeFormValues } from "recipe-website-common/components/Form/formContext";
import { useTagLabel } from "recipe-website-common/context/TagLabelsContext";
import { editValuesOf } from "recipe-website-common/util/editRequest";
import { hostnameLabel } from "recipe-website-common/util/hostnameLabel";
import type { SourceGroups } from "recipe-website-common/util/lineGroups";
import { isModelUsed } from "recipe-website-common/util/modelUsed";
import {
  reviewReadAll,
  type ReadAllReview as Review,
  type ReviewForm,
} from "recipe-editor/controller/curation/readAllReview";
import type {
  ReadAllDraft,
  ReadAllResult,
} from "recipe-editor/controller/readAll";
import { UNSTORED_KEEP_MS } from "recipe-editor/controller/jobs/unstored";
import type { JobRecord } from "recipe-editor/controller/jobs/views";
import ImportProgress, {
  type ProgressWords,
  type UnfollowedImport,
} from "./ImportProgress";
import { ReadAllReview } from "./ReadAllReview";
import {
  keepNutritionAction,
  readAllResultAction,
  readAllStartAction,
} from "./readAllActions";
import { draftOf } from "./ReadyToCook";

const READ_WORDS: ProgressWords = {
  noun: "Read",
  running: "Reading everything…",
  done: "Read: the changes are ready to look over.",
};

/** The form as the read and its review take it. */
export interface ReadableForm {
  values: RecipeFormValues;
  hasImage: boolean;
  hasVideo: boolean;
  /** It has changes of its own that a save takes along. */
  unsaved: boolean;
}

/** What an import has just read into the form. */
export interface PageAtHand {
  sourceGroups?: SourceGroups;
  suggestedTags?: string[];
}

export interface ReadEverythingProps {
  /** The recipe being edited; none for a new one. */
  slug?: string;
  /** Who reads ("Claude", "local model qwen3.5:9b"). */
  model: string;
  /** The page a read starts from, when there is one to fetch. */
  sourceUrl?: string;
  /** An import read the page a moment ago: it is not fetched again. */
  atHand?: PageAtHand;
  /** A read to follow, or whose answer to open: `?read=<job>`. */
  initialJob?: string;
  /** "save", "create the recipe". */
  saveWords: string;
  readForm(): ReadableForm | undefined;
  /** Lay the taken parts in the form; `save` presses its button too. */
  onAccept(review: Review, how: "save" | "form"): void;
  /** The job a reload of this page should follow; none, no longer. */
  onFollow?(job: string | undefined): void;
}

function reviewForm({ values, hasImage, hasVideo }: ReadableForm): ReviewForm {
  return { values: editValuesOf(values), hasImage, hasVideo };
}

/** A person is typing: a dialog would take the keyboard from them. */
function typing(): boolean {
  const at = document.activeElement;
  return (
    at instanceof HTMLElement &&
    (at.isContentEditable ||
      at instanceof HTMLTextAreaElement ||
      (at instanceof HTMLInputElement &&
        !["button", "checkbox", "radio", "submit"].includes(at.type)))
  );
}

export default function ReadEverything({
  slug,
  model,
  sourceUrl,
  atHand,
  initialJob,
  saveWords,
  readForm,
  onAccept,
  onFollow,
}: ReadEverythingProps) {
  const tagLabel = useTagLabel();
  const [job, setJob] = useState(initialJob);
  const [settled, setSettled] = useState<string>();
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState<string>();
  const [result, setResult] = useState<ReadAllResult>();
  /** The form as it was when the review was last opened. */
  const [seen, setSeen] = useState<ReadableForm>();
  const [picks, setPicks] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [unfollowed, setUnfollowed] = useState<
    (UnfollowedImport & { job: string }) | undefined
  >();
  const running = !!job && settled !== job;
  const follow = useRef(onFollow);
  const read = useRef(readForm);
  useEffect(() => {
    follow.current = onFollow;
    read.current = readForm;
  });

  const review = useMemo(
    () =>
      result && seen
        ? reviewReadAll(result, reviewForm(seen), picks, tagLabel)
        : undefined,
    [result, seen, picks, tagLabel],
  );

  const settle = useCallback(
    (id: string, found: ReadAllResult | undefined, why?: string) => {
      setSettled(id);
      if (!found) {
        if (why) setMessage(why);
        return;
      }
      if (found.slug !== slug) {
        setMessage("That job isn't a read of this recipe.");
        return;
      }
      const now = read.current();
      if (!now) return;
      const first = reviewReadAll(found, reviewForm(now));
      setResult(found);
      setSeen(now);
      setPicks({});
      setProblem(undefined);
      if (first.parts.length > 0 && !typing()) setOpen(true);
    },
    [slug],
  );

  const onSettled = useCallback(
    (meta: JobRecord) =>
      settle(
        meta.id,
        meta.status === "done" && meta.kind === "read-all"
          ? (meta.result as ReadAllResult | undefined)
          : undefined,
        meta.kind !== "read-all"
          ? "That job isn't a read of this recipe."
          : undefined,
      ),
    [settle],
  );

  /* A job with no record (38-Tb5): its answer by a bounded long-poll. */
  const unfollowedJob =
    unfollowed && !unfollowed.status ? unfollowed.job : undefined;
  useEffect(() => {
    if (!unfollowedJob) return;
    const id = unfollowedJob;
    let stopped = false;
    const deadline = Date.now() + UNSTORED_KEEP_MS;
    void (async () => {
      while (!stopped) {
        const answer = await readAllResultAction(id).catch(
          (
            error: unknown,
          ): Awaited<ReturnType<typeof readAllResultAction>> => ({
            message: String(error),
          }),
        );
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
            : (answer.message ?? "Stopped waiting for the read."),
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
    setResult(undefined);
    const now = readForm();
    if (!now) {
      setMessage("The form isn't ready yet. Try again.");
      return;
    }
    setStarting(true);
    try {
      const { values } = now;
      const draft: ReadAllDraft = {
        ...draftOf(values, atHand?.sourceGroups),
        ...(sourceUrl ? { url: sourceUrl } : {}),
        description: values.description,
        notes: values.notes ?? [],
        tags: values.tags,
        ...(Object.values(values.drink).some((part) => part.trim())
          ? {
              drink: Object.fromEntries(
                Object.entries(values.drink).filter(([, part]) => part.trim()),
              ) as ReadAllDraft["drink"],
            }
          : {}),
        hasImage: now.hasImage,
        hasVideo: now.hasVideo,
        ...(atHand ? { pageRead: true } : {}),
        ...(atHand?.suggestedTags
          ? { suggestedTags: atHand.suggestedTags }
          : {}),
      };
      const started = await readAllStartAction(slug, draft);
      if (!started.job) {
        setMessage(started.message ?? "The read did not start.");
        return;
      }
      setUnfollowed(
        started.stored === false ? { job: started.job } : undefined,
      );
      setJob(started.job);
      if (started.stored !== false) follow.current?.(started.job);
    } catch (error) {
      setMessage(
        `The read did not start: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setStarting(false);
    }
  };

  const reopen = () => {
    const now = readForm();
    if (!now) return;
    setSeen(now);
    setProblem(undefined);
    setOpen(true);
  };

  const accept = async (how: "save" | "form") => {
    const now = readForm();
    if (!result || !now) return;
    const last = reviewReadAll(result, reviewForm(now), picks, tagLabel);
    setProblem(undefined);
    setAccepting(true);
    try {
      if (last.nutrition.length > 0) {
        const kept = await keepNutritionAction(last.nutrition);
        if ("message" in kept) {
          setProblem(`The nutrition was not kept: ${kept.message}`);
          return;
        }
      }
      setOpen(false);
      setResult(undefined);
      follow.current?.(undefined);
      if (slug && last.changed.length === 0 && !hasImports(last)) {
        setMessage("Kept in your nutrition values. The recipe is as it was.");
        return;
      }
      setMessage(
        how === "save"
          ? undefined
          : "The changes are in the form. Nothing is saved yet.",
      );
      onAccept(last, how);
    } catch (error) {
      setProblem(
        `Nothing was saved: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setAccepting(false);
    }
  };

  const found = review?.parts.length ?? 0;
  const failed = review?.failed ?? [];
  const waiting = !!review && found > 0;
  return (
    <section
      aria-labelledby="read-everything-heading"
      className="flex flex-col gap-3 rounded-lg border-2 border-primary bg-card px-4 py-3 sm:px-5"
      data-testid="read-everything"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2
            id="read-everything-heading"
            className="font-display text-base leading-6 font-semibold tracking-[-0.01em]"
          >
            Read everything with AI
          </h2>
          <p className="text-sm text-muted-foreground">
            {model[0].toUpperCase() + model.slice(1)} reads{" "}
            {sourceUrl && !atHand
              ? `the recipe and its page on ${hostnameLabel(sourceUrl)}`
              : "the recipe"}{" "}
            once, for what is missing: groups, times, what each step uses, prep
            groups, grams, nutrition and tags. You look over all of it in one
            place.
          </p>
        </div>
        {waiting && !open ? (
          <Button
            type="button"
            className="h-12 px-5 max-sm:w-full"
            onClick={reopen}
          >
            Review {found} {found === 1 ? "part" : "parts"}
          </Button>
        ) : null}
        {!running ? (
          <Button
            type="button"
            variant={waiting ? "outline" : "default"}
            className="h-12 px-5 max-sm:w-full"
            disabled={starting || accepting}
            onClick={() => void start()}
          >
            {result ? "Read again" : "Read everything"}
          </Button>
        ) : null}
      </div>

      {job ? (
        <ImportProgress
          key={job}
          job={job}
          words={READ_WORDS}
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
        className={message || (review && !open) ? "text-sm" : "sr-only"}
        data-testid="read-everything-said"
      >
        {message ??
          (review && !open
            ? found > 0
              ? `${found} ${found === 1 ? "part has" : "parts have"} changes. Nothing is saved yet.`
              : failed.length > 0
                ? `Nothing to add. Not read this time: ${failed.map(({ title, said }) => `${title} (${said.replace(/\.$/, "")})`).join("; ")}.`
                : "Nothing to add: the recipe has everything this read can find."
            : "")}
      </p>

      {review && found > 0 ? (
        <ReadAllReview
          open={open}
          review={review}
          readBy={readByWords(result)}
          saveWords={saveWords}
          unsaved={!!seen?.unsaved}
          busy={accepting}
          {...(problem ? { problem } : {})}
          onOpenChange={(next) => {
            if (!accepting) setOpen(next);
          }}
          onPick={(id, taken) => setPicks((held) => ({ ...held, [id]: taken }))}
          onAccept={(how) => void accept(how)}
        />
      ) : null}
    </section>
  );
}

const hasImports = ({ imports }: Review) =>
  Object.values(imports).some((value) => value !== undefined);

/** "Read by Claude." */
function readByWords(result: ReadAllResult | undefined): string {
  const used = result?.modelUsed;
  if (!isModelUsed(used) || used.use === "none") return "";
  return used.use === "claude"
    ? "Read by Claude."
    : `Read by the local model${used.model ? ` ${used.model}` : ""}.`;
}
