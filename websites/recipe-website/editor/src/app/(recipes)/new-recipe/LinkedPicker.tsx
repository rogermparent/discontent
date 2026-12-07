"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { LinkedPick } from "recipe-editor/controller/formImport";
import type { LlmMode } from "recipe-editor/controller/llm/mode";
import type { ModelChoice } from "recipe-editor/controller/llm/modelChoice";
import {
  nextChunk,
  progressLine,
  type RoundupOutcome,
  type RoundupPick,
} from "recipe-editor/controller/roundupPicker";
import { hostnameLabel } from "recipe-website-common/util/hostnameLabel";
import { JobFollow } from "@/jobs/JobFollow";
import {
  importLinkedAction,
  importLinkedResult,
  type LinkedImportAnswer,
} from "./roundupActions";
import { OutcomeList, PickList, SelectAllNone } from "./PickList";

const STATUS_LABEL: Record<RoundupOutcome["status"], string> = {
  imported: "imported",
  existing: "already here — linked",
  "would-import": "would import",
  failed: "failed",
  skipped: "skipped",
  dropped: "site dropped",
  "not-attempted": "not attempted",
  "not-a-recipe": "not a recipe",
  /* 62m: pasted links' only; a linked pick never is. */
  "needs-you": "needs you",
};

const WHERE: Record<string, string> = {
  ingredient: "on an ingredient line",
  step: "in a step",
  note: "in the card's notes",
  body: "in the post",
};

/**
 * 62a: the recipes the imported page links to, as a pick list — after the
 * page is read, not instead of it. Each is ticked, "already here" ones too
 * (ticking one links the lines that use it; nothing is imported again).
 * **Import N selected** runs the ticked ones a few per job (an
 * `import-list` job with `linked`, `ROUNDUP_CHUNK` a call), one site at a
 * time and 15 s apart, with a progress line, Stop and Resume — the roundup
 * picker's loop (35r). Each answer comes back to the form (`onAnswer`):
 * the linked recipes are saved as their own recipes, and this recipe's
 * lines that use them are rewritten in the form, marked to keep or undo
 * before Save (D7). A page with no recipe on it is "not a recipe" without a
 * model's reading (Da2).
 */
export function LinkedPicker({
  pick,
  parentLines,
  llm,
  model,
  onAnswer,
  onRunningChange,
}: {
  pick: LinkedPick;
  /** The form's reading of the page: the lines the list was made from. */
  parentLines?: { ingredient: string; type?: "heading" }[];
  llm?: LlmMode;
  model?: ModelChoice;
  onAnswer(answer: LinkedImportAnswer): void;
  onRunningChange?(running: boolean): void;
}) {
  const { items } = pick;
  const [selected, setSelected] = useState<Set<number>>(
    () => new Set(items.map((item) => item.n)),
  );
  const [queue, setQueue] = useState<RoundupPick[]>([]);
  const [current, setCurrent] = useState<RoundupPick[]>([]);
  const [outcomes, setOutcomes] = useState<RoundupOutcome[]>([]);
  const [total, setTotal] = useState(0);
  const [warnings, setWarnings] = useState<string[]>(pick.warnings ?? []);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stopRef = useRef(false);
  const [following, setFollowing] = useState<{
    job: string;
    title: string;
  } | null>(null);
  const endedRef = useRef<((error?: string) => void) | null>(null);
  const follow = (job: string, title: string) =>
    new Promise<string | undefined>((resolve) => {
      endedRef.current = resolve;
      setFollowing({ job, title });
    });
  const onFollowEnded = useCallback((_meta: unknown, lost?: string) => {
    const resolve = endedRef.current;
    endedRef.current = null;
    resolve?.(lost);
  }, []);

  /* Leaving the page stops after the call in flight (as the roundup's). */
  useEffect(
    () => () => {
      stopRef.current = true;
      const resolve = endedRef.current;
      endedRef.current = null;
      resolve?.("the page was left");
    },
    [],
  );

  const picked = items.filter((item) => selected.has(item.n));

  const run = async (start: RoundupPick[]) => {
    stopRef.current = false;
    setStopping(false);
    setRunning(true);
    onRunningChange?.(true);
    setError(null);
    let left = start;
    try {
      while (left.length > 0 && !stopRef.current) {
        const { chunk, rest } = nextChunk(left);
        setCurrent(chunk);
        const begun = await importLinkedAction({
          url: pick.page,
          picks: chunk,
          ...(parentLines ? { parentLines } : {}),
          ...(llm ? { llm } : {}),
          ...(model ? { model } : {}),
        });
        if ("error" in begun) {
          setError(begun.error.message);
          break;
        }
        if (!("answer" in begun)) {
          const lost = await follow(
            begun.job,
            `Importing linked ${chunk.map(({ n }) => n).join(", ")}`,
          );
          if (lost) {
            setError(`Lost touch with the job: ${lost}`);
            break;
          }
        }
        const answer =
          "answer" in begun
            ? begun.answer
            : await importLinkedResult(begun.job, chunk);
        if ("error" in answer) {
          setError(answer.error.message);
          break;
        }
        onAnswer(answer);
        setOutcomes((before) => [...before, ...answer.outcomes]);
        if (answer.warnings?.length) {
          setWarnings((before) => [
            ...new Set([...before, ...answer.warnings!]),
          ]);
        }
        left = [...answer.requeue, ...rest];
        setQueue(left);
        if (answer.stalled) break;
      }
    } finally {
      setQueue(left);
      setCurrent([]);
      setFollowing(null);
      setRunning(false);
      onRunningChange?.(false);
      setStopping(false);
    }
  };

  const startImport = () => {
    const picks = picked.map(({ n, url, name }) => ({ n, url, name }));
    setOutcomes([]);
    setTotal(picks.length);
    setQueue(picks);
    void run(picks);
  };

  const toggle = (n: number) =>
    setSelected((before) => {
      const next = new Set(before);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });

  if (items.length === 0) return null;
  const started = total > 0;
  return (
    <section className="mt-2 flex flex-col gap-2" data-testid="linked-pick">
      <h3 className="font-semibold">Linked recipes · {items.length}</h3>
      <p className="text-sm text-muted-foreground">
        This page links {items.length === 1 ? "a recipe" : "recipes"} it uses.
        Tick the ones to import: each is saved as its own recipe, and the lines
        here that use it link it — marked below, to keep or undo before you
        save. One site at a time, 15 s apart; links open in a new tab.
      </p>
      {warnings.length > 0 && (
        <ul
          className="text-sm text-muted-foreground"
          data-testid="linked-warnings"
        >
          {warnings.map((warning) => (
            <li key={warning}>! {warning}</li>
          ))}
        </ul>
      )}
      <SelectAllNone
        disabled={running}
        onAll={() => setSelected(new Set(items.map((item) => item.n)))}
        onNone={() => setSelected(new Set())}
      />
      <PickList
        idPrefix="linked-item"
        testId="linked-items"
        selected={selected}
        disabled={running}
        onToggle={toggle}
        rows={items.map((item) => ({
          n: item.n,
          name: item.name,
          extra: (
            <>
              <a
                className="text-muted-foreground underline"
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {hostnameLabel(item.url) ?? item.url}
              </a>
              <span className="text-muted-foreground">
                {item.line
                  ? `on “${item.line}”`
                  : item.where
                    ? WHERE[item.where]
                    : null}
              </span>
              {item.existing && (
                <span
                  className="text-muted-foreground"
                  data-testid="linked-item-existing"
                >
                  already here as{" "}
                  <Link
                    className="underline"
                    href={`/recipe/${item.existing}`}
                    target="_blank"
                    rel="noopener"
                  >
                    {item.existing}
                  </Link>
                </span>
              )}
            </>
          ),
        }))}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={running || picked.length === 0}
          onClick={startImport}
        >
          {running ? "Importing…" : `Import ${picked.length} selected`}
        </Button>
        {!running && queue.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => void run(queue)}
          >
            Resume ({queue.length} left)
          </Button>
        )}
      </div>
      {error && (
        <p className="border-l-2 border-destructive pl-2 text-sm" role="alert">
          {error}
        </p>
      )}
      {started && (
        <div className="flex flex-col gap-1">
          <p role="status" data-testid="linked-progress" className="text-sm">
            {progressLine({ outcomes, total, current, stopping })}
          </p>
          {running && (
            <div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={stopping}
                onClick={() => {
                  stopRef.current = true;
                  setStopping(true);
                }}
              >
                Stop
              </Button>
            </div>
          )}
          {following && (
            <JobFollow
              key={following.job}
              job={following.job}
              title={following.title}
              testId="linked-job"
              onEnded={onFollowEnded}
            />
          )}
          <OutcomeList
            testId="linked-results"
            outcomes={outcomes.map((outcome) => ({
              n: outcome.n,
              key: `${outcome.n}-${outcome.url}`,
              name: outcome.name,
              status: STATUS_LABEL[outcome.status],
              slug: outcome.slug,
              message: outcome.message,
            }))}
          />
        </div>
      )}
    </section>
  );
}
