"use client";

import Link from "next/link";
import { AlertTriangle, LoaderCircle } from "lucide-react";
import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { cn } from "@discontent/component-library/lib/utils";
import { Segmented } from "recipe-website-common/components/TagPage/parts";
import { AUTO_APPROVED_WORDS } from "recipe-editor/controller/agent/held";
import type {
  CuratorWaiting,
  WaitingDone,
  WaitingItem,
  WaitingLine,
} from "recipe-editor/controller/agent/waiting";
import {
  applyDecision,
  DecisionCard,
  itemKindWords,
  lineWords,
  skipDecisions,
  tickable,
  tickedByDefault,
} from "./DecisionCard";
import { heldKey, useLater } from "./laterStore";
import { ImportAnyway } from "./ImportAnyway";
import { OneAtATime } from "./OneAtATime";
import { runStateWords } from "./RecentRuns";
import { queuedWords } from "./queuedWords";
import { ReviewThumb } from "./RunParts";
import { When } from "./time";
import { useWaiting, type WaitingDecision } from "./useWaiting";

/** The pane beside the list shows from this width (Tailwind's `xl`). */
const WIDE = "(min-width: 80rem)";

function useWide(): boolean {
  /* No `matchMedia` (an old browser, a test's DOM): the narrow layout. */
  const subscribe = useCallback((callback: () => void) => {
    if (typeof window.matchMedia !== "function") return () => {};
    const list = window.matchMedia(WIDE);
    list.addEventListener("change", callback);
    return () => list.removeEventListener("change", callback);
  }, []);
  return useSyncExternalStore(
    subscribe,
    () =>
      typeof window.matchMedia === "function" &&
      window.matchMedia(WIDE).matches,
    () => false,
  );
}

function isField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    !!target.closest("input, textarea, select, [contenteditable='true']")
  );
}

type Tab = "waiting" | "working" | "done";

/** A tape label (41h's, `make.css`): the line a group came from. */
function Tape({ children }: { children: ReactNode }) {
  return (
    <span className="make-tape shrink-0" data-kind="have">
      <span className="px-2 font-mono text-xs leading-6">{children}</span>
    </span>
  );
}

/** A row's chip: new, close to yours, a must missed, still working. */
function rowChip(line: WaitingLine, item: WaitingItem): ReactNode {
  if (line.live) return "its run is working";
  if (item.kind === "import" && item.yours) {
    return (
      <>
        <AlertTriangle aria-hidden className="size-3.5" />≈ like your{" "}
        {item.yours.name}
      </>
    );
  }
  if (item.call.taken) {
    return (
      <>
        <AlertTriangle aria-hidden className="size-3.5" />
        slug taken
      </>
    );
  }
  if (item.misses?.length) return `misses “${item.misses[0]}”`;
  if (item.kind === "import") return "new";
  if (item.kind === "plan") return item.older ? "older version" : "a new plan";
  if (item.kind === "replace") return "compare first";
  if (item.kind === "tag" || item.kind === "ready") return "review in its run";
  return undefined;
}

/** A decided call in words, for Done. */
function doneWords(done: WaitingDone): string {
  const call = done.item.call;
  switch (call.state) {
    case "applied":
      return call.auto
        ? AUTO_APPROVED_WORDS
        : call.tool === "recipe_import"
          ? "Imported"
          : "Saved";
    case "discarded":
      return "Skipped";
    case "queued":
      return queuedWords(call);
    case "failed":
      return `Failed${call.error ? `: ${call.error}` : ""}`;
    case "expired":
      return "Expired";
    default:
      return call.state;
  }
}

/**
 * 65e, variant B "Waiting on you" (Roger's x01): `/curator` opens on the
 * decisions, not on a run — one list of every held change across the
 * recent runs, grouped by the line of the ask that held it, under three
 * tabs by state (Waiting on you, Working, Done). A row ticks; what is sure
 * is ticked for you (a new pick), a close call or a plan never is; one bar
 * imports or skips the ticked, each to its own run's review (Imports
 * queued, 62k). On a wide screen the picked row shows in full beside the
 * list — the pick beside your close recipe — and on a narrower one a row
 * opens one-at-a-time (variant C) as a modal over this list, which also
 * walks the whole backlog oldest first (x04).
 *
 * J and K move the picked row, X ticks it, while focus is in the list.
 */
export function WaitingView({ initialTab = "waiting" }: { initialTab?: Tab }) {
  const { waiting, error, decide } = useWaiting();
  const wide = useWide();
  const headingId = useId();
  const paneHeadingId = useId();
  const paneErrorId = useId();
  const [tab, setTab] = useState<Tab>(initialTab);
  /* Rows go by `heldKey`: a call's own id repeats from run to run, so one
   * run's tick or skip would take another's row with it. */
  /* Ticks the person changed; the rest follow `tickedByDefault`. */
  const [ticks, setTicks] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [picked, setPicked] = useState<string>();
  const [sending, setSending] = useState<ReadonlySet<string>>(new Set());
  const [barError, setBarError] = useState<string>();
  const [paneError, setPaneError] = useState<{ held: string; error: string }>();
  const [walk, setWalk] = useState<{ open: boolean; at?: string }>({
    open: false,
  });
  /* The walk has no trigger: focus goes back to what opened it, or (a row
   * decided meanwhile, gone) to the list's heading. */
  const opener = useRef<HTMLElement | null>(null);
  const openWalk = (at?: string) => {
    opener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setWalk({ open: true, ...(at ? { at } : {}) });
  };

  const lines = useMemo(() => waiting?.lines ?? [], [waiting]);
  const rows = useMemo(
    () =>
      lines.flatMap((line) =>
        line.items
          .filter((item) => !sending.has(heldKey(item)))
          .map((item) => ({ line, item })),
      ),
    [lines, sending],
  );
  /* The clock the default ticks are read against: the read's own time,
   * so a render never ticks a row the last one didn't. */
  const readAt = waiting?.at ?? 0;
  const isTicked = (line: WaitingLine, item: WaitingItem) =>
    tickable(line, item) &&
    (ticks.get(heldKey(item)) ?? tickedByDefault(line, item, readAt));
  const ticked = rows.filter(({ line, item }) => isTicked(line, item));
  /* The pane: the picked row — kept, disabled, while it is being sent and
   * until the read that drops it (65e review: a second click on a card
   * just sent never lands on a row that slid into its place). */
  const current =
    lines
      .flatMap((line) => line.items.map((item) => ({ line, item })))
      .find(({ item }) => heldKey(item) === picked) ??
    (wide && sending.size === 0 ? rows[0] : undefined);

  /* A sent row leaves the list once the next read has it decided: each
   * new read drops the sent calls it no longer holds. */
  const [seenWaiting, setSeenWaiting] = useState(waiting);
  if (waiting !== seenWaiting) {
    setSeenWaiting(waiting);
    if (waiting && sending.size > 0) {
      const still = new Set(
        waiting.lines.flatMap((line) => line.items.map(heldKey)),
      );
      const left = [...sending].filter((id) => still.has(id));
      if (left.length !== sending.size) setSending(new Set(left));
    }
  }

  /**
   * Decisions sent, one POST per run: each refused run's rows come back,
   * the others stay sent; answers the refusals in words naming each run's
   * ask, or nothing when every run took its own.
   */
  const send = async (
    decisions: {
      run: string;
      ask: string;
      item: WaitingItem;
      decisions: WaitingDecision[];
    }[],
  ): Promise<string | undefined> => {
    const byRun = new Map<string, WaitingDecision[]>();
    const asks = new Map<string, string>();
    for (const each of decisions) {
      byRun.set(each.run, [...(byRun.get(each.run) ?? []), ...each.decisions]);
      if (!asks.has(each.run)) asks.set(each.run, each.ask);
    }
    const keys = decisions.map((each) => heldKey(each.item));
    setSending((before) => new Set([...before, ...keys]));
    const refused = await decide(byRun);
    if (refused.size === 0) return undefined;
    const back = new Set(
      decisions
        .filter((each) => refused.has(each.run))
        .map((each) => heldKey(each.item)),
    );
    setSending((before) => new Set([...before].filter((id) => !back.has(id))));
    return [...refused]
      .map(([run, words]) => `Not sent for “${asks.get(run) ?? run}”: ${words}`)
      .join(" ");
  };

  const bulk = async (apply: boolean) => {
    setBarError(undefined);
    const refused = await send(
      ticked.map(({ line, item }) => ({
        run: line.run,
        ask: line.ask,
        item,
        decisions: apply ? [applyDecision(item)] : skipDecisions(item),
      })),
    );
    if (refused) setBarError(refused);
  };

  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (isField(event.target) || rows.length === 0) return;
    const key = event.key.toLowerCase();
    const at = rows.findIndex(
      ({ item }) => current && heldKey(item) === heldKey(current.item),
    );
    if (key === "j" || key === "k") {
      event.preventDefault();
      const next =
        rows[
          Math.max(0, Math.min(rows.length - 1, at + (key === "j" ? 1 : -1)))
        ];
      if (next) {
        setPicked(heldKey(next.item));
        document.getElementById(`waiting-row-${heldKey(next.item)}`)?.focus();
      }
    } else if (key === "x") {
      /* The row whose checkbox has focus, or else the picked row. */
      const focused =
        event.target instanceof HTMLElement
          ? event.target.closest<HTMLElement>("[data-held]")?.dataset.held
          : undefined;
      const row = rows.find(({ item }) => heldKey(item) === focused) ?? current;
      if (!row || !tickable(row.line, row.item)) return;
      event.preventDefault();
      const id = heldKey(row.item);
      setTicks((before) =>
        new Map(before).set(id, !isTicked(row.line, row.item)),
      );
    }
  };

  const open = (item: WaitingItem) => {
    if (wide) setPicked(heldKey(item));
    else openWalk(heldKey(item));
  };

  const pending = waiting?.pending ?? 0;
  /* What the walk can decide: a run still working holds its rows back. */
  const walkable = lines
    .filter((line) => !line.live)
    .reduce((sum, line) => sum + line.items.length, 0);
  const working = waiting?.working ?? [];
  const done = waiting?.done ?? [];
  const imports = ticked.filter(({ item }) => item.kind === "import").length;
  const applyWords =
    imports === ticked.length
      ? `Import ${ticked.length}`
      : `Save ${ticked.length}`;

  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-4"
      data-testid="curator-waiting"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex flex-col gap-1">
          <h2
            id={headingId}
            tabIndex={-1}
            className="m-0 font-display text-2xl font-bold tracking-tight sm:text-3xl"
          >
            Waiting on you
          </h2>
          <p className="text-sm text-muted-foreground">
            Nothing is written until you say so.
          </p>
        </div>
        {walkable > 0 && (
          <Button type="button" variant="outline" onClick={() => openWalk()}>
            One at a time
            <span className="sr-only">: walk all {walkable} held changes</span>
          </Button>
        )}
      </div>
      <Segmented
        label="Show"
        testId="curator-waiting-tabs"
        value={tab}
        onChange={setTab}
        className="grid grid-cols-3 sm:inline-grid sm:self-start"
        options={[
          { id: "waiting", label: `Waiting ${pending}` },
          { id: "working", label: `Working ${working.length}` },
          { id: "done", label: `Done ${done.length}` },
        ]}
      />
      {error && !waiting ? (
        <p role="alert" className="text-sm">
          Can&apos;t read what is waiting right now: {error}
        </p>
      ) : !waiting ? (
        <p className="text-sm text-muted-foreground">Reading what is held…</p>
      ) : tab === "working" ? (
        <WorkingList working={working} />
      ) : tab === "done" ? (
        <DoneList
          done={done}
          onRetry={(entry) =>
            void send([
              {
                run: entry.run,
                ask: entry.ask,
                item: entry.item,
                decisions: [
                  {
                    call: entry.item.call.id,
                    apply: true,
                    retry: true,
                    queue: true,
                    ...(entry.item.call.retrySlug
                      ? { slug: entry.item.call.retrySlug }
                      : {}),
                  },
                ],
              },
            ]).then((refused) => {
              if (refused) setBarError(refused);
            })
          }
          {...(barError ? { error: barError } : {})}
        />
      ) : rows.length === 0 ? (
        <p className="text-sm" data-testid="curator-waiting-empty">
          Nothing is waiting on you.
          {working.length > 0
            ? ` ${working.length} ${working.length === 1 ? "run is" : "runs are"} still working.`
            : " What a run holds for your OK lists here — start one from New ask."}
        </p>
      ) : (
        <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_21rem]">
          <div
            className="flex min-w-0 flex-col gap-5"
            onKeyDown={onListKey}
            data-testid="curator-waiting-list"
          >
            {lines.map((line) => {
              const shown = line.items.filter(
                (item) => !sending.has(heldKey(item)),
              );
              if (shown.length === 0) return null;
              return (
                <LineGroup
                  key={line.key}
                  line={line}
                  items={shown}
                  picked={current && heldKey(current.item)}
                  isTicked={isTicked}
                  onTick={(id, value) =>
                    setTicks((before) => new Map(before).set(id, value))
                  }
                  onOpen={open}
                  onPick={setPicked}
                  onAnyway={(decision) =>
                    decide(new Map([[line.run, [decision]]])).then((refused) =>
                      refused.get(line.run),
                    )
                  }
                  onSkip={(item) =>
                    void send([
                      {
                        run: line.run,
                        ask: line.ask,
                        item,
                        decisions: skipDecisions(item),
                      },
                    ]).then((refused) => {
                      if (refused) setBarError(refused);
                    })
                  }
                />
              );
            })}
            <div
              data-testid="curator-waiting-bar"
              className={cn(
                "sticky-chrome bottom-[calc(3.5rem+var(--timer-tray,0px)+env(safe-area-inset-bottom))] z-30 -mx-4 flex flex-wrap items-center gap-2 border-t border-border bg-card px-4 py-2.5 shadow-[0_-4px_6px_-1px_rgb(0_0_0/0.06)]",
                "sm:bottom-[var(--timer-tray,0px)] sm:mx-0 sm:rounded-lg sm:border sm:px-3 print:hidden",
              )}
            >
              <p className="grow text-sm" aria-live="polite">
                <span className="font-semibold">{ticked.length} ticked</span>
                <span className="text-muted-foreground">
                  {" "}
                  · a close call, a plan or a tagging is never ticked for you
                </span>
              </p>
              <Button
                type="button"
                variant="outline"
                disabled={ticked.length === 0}
                onClick={() => void bulk(false)}
              >
                Skip ticked
              </Button>
              <Button
                type="button"
                disabled={ticked.length === 0}
                onClick={() => void bulk(true)}
              >
                {applyWords}
              </Button>
              {barError && (
                <p role="alert" className="w-full text-sm">
                  {barError}
                </p>
              )}
            </div>
          </div>
          {wide && current ? (
            <aside
              aria-label="The picked change"
              className="hidden min-w-0 self-start rounded-lg border border-border bg-card p-4 xl:block"
              data-testid="curator-waiting-pane"
            >
              <DecisionCard
                key={heldKey(current.item)}
                line={current.line}
                item={current.item}
                size="pane"
                headingId={paneHeadingId}
                busy={sending.size > 0}
                {...(paneError?.held === heldKey(current.item)
                  ? { error: paneError.error, errorId: paneErrorId }
                  : {})}
                onDecide={(decisions) => {
                  if (sending.size > 0) return;
                  const held = heldKey(current.item);
                  setPaneError(undefined);
                  /* Held on this card until the read that drops it. */
                  setPicked(held);
                  const { run, ask } = current.line;
                  const { item } = current;
                  void send([{ run, ask, item, decisions }]).then((refused) => {
                    if (refused) setPaneError({ held, error: refused });
                  });
                }}
              />
            </aside>
          ) : null}
        </div>
      )}
      <OneAtATime
        lines={lines}
        open={walk.open}
        onOpenChange={(value) =>
          setWalk((before) => ({ ...before, open: value }))
        }
        {...(walk.at ? { startAt: walk.at } : {})}
        decide={(run, decisions) =>
          decide(new Map([[run, decisions]])).then((refused) =>
            refused.get(run),
          )
        }
        onClosed={() => {
          const back = opener.current;
          if (back?.isConnected) back.focus();
          else document.getElementById(headingId)?.focus();
        }}
      />
    </section>
  );
}

/** One line of an ask and the changes it holds. */
function LineGroup({
  line,
  items,
  picked,
  isTicked,
  onTick,
  onOpen,
  onPick,
  onSkip,
  onAnyway,
}: {
  line: WaitingLine;
  items: WaitingItem[];
  picked?: string;
  isTicked: (line: WaitingLine, item: WaitingItem) => boolean;
  onTick: (id: string, value: boolean) => void;
  onOpen: (item: WaitingItem) => void;
  onPick: (id: string) => void;
  onSkip: (item: WaitingItem) => void;
  /** "Import it anyway" on a page the line's run set aside. */
  onAnyway: (decision: WaitingDecision) => Promise<string | undefined>;
}) {
  const groupId = useId();
  /* 71h: what One at a time put off, now or on an earlier visit. */
  const later = useLater();
  return (
    <section
      aria-labelledby={groupId}
      className="flex min-w-0 flex-col gap-1.5"
      data-testid="curator-waiting-line"
      data-run={line.run}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Tape>
          <span data-testid="curator-time">
            <When epoch={line.at} />
          </span>{" "}
          · {lineWords(line)}
        </Tape>
        <h3
          id={groupId}
          className="m-0 min-w-0 grow text-base font-semibold [overflow-wrap:anywhere]"
        >
          {line.ask}
        </h3>
        <Link
          href={`/curator?run=${encodeURIComponent(line.run)}`}
          className="inline-flex min-h-6 items-center text-sm underline underline-offset-2"
        >
          Open its run
          <span className="sr-only">: {line.ask}</span>
        </Link>
      </div>
      {(line.constraints?.length ?? 0) > 0 && (
        <p className="text-xs text-muted-foreground">
          Wishes: {line.constraints?.join(" · ")}
        </p>
      )}
      <ul className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card">
        {items.map((item) => {
          const id = heldKey(item);
          const can = tickable(line, item);
          const chip = rowChip(line, item);
          const selected = picked === id;
          return (
            <li
              key={id}
              data-testid="curator-waiting-row"
              data-call={item.call.id}
              data-held={id}
              data-kind={item.kind}
              className={cn(
                "flex min-w-0 items-center gap-3 border-t border-border px-3 py-2.5 first:border-t-0",
                selected &&
                  "bg-accent text-accent-foreground shadow-[inset_3px_0_0_var(--primary)]",
              )}
            >
              {can ? (
                <Checkbox
                  aria-label={`Tick ${item.name}`}
                  checked={isTicked(line, item)}
                  onCheckedChange={(value) => onTick(id, value === true)}
                  className="size-6"
                />
              ) : (
                <span aria-hidden className="size-6 shrink-0" />
              )}
              <ReviewThumb
                slug={item.plan?.items[0]?.slug ?? item.call.id}
                name={item.name}
                className="hidden sm:block"
              />
              <div className="flex min-w-0 grow flex-col gap-0.5">
                <button
                  type="button"
                  id={`waiting-row-${id}`}
                  onClick={() => onOpen(item)}
                  onFocus={() => onPick(id)}
                  aria-current={selected ? "true" : undefined}
                  className="min-h-6 self-start text-left font-display text-base font-semibold underline-offset-2 hover:underline [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {item.name}
                  <span className="sr-only">: {itemKindWords(item)}</span>
                </button>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs text-muted-foreground">
                  {item.site && <span>{item.site}</span>}
                  {chip && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full border border-border px-1.5 leading-5 text-foreground"
                      data-testid="curator-waiting-chip"
                    >
                      {chip}
                    </span>
                  )}
                  {later.has(heldKey(item)) && <span>for later</span>}
                  {item.meets?.length ? (
                    <span>meets “{item.meets.join("”, “")}”</span>
                  ) : null}
                </span>
              </div>
              {item.call.state === "pending" && !line.live && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-8 shrink-0"
                  aria-label={`Skip ${item.name}`}
                  onClick={() => onSkip(item)}
                >
                  Skip
                </Button>
              )}
            </li>
          );
        })}
        {line.close?.map((close) => (
          <li
            key={close.url}
            data-testid="curator-waiting-close"
            className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-2 text-sm text-muted-foreground"
          >
            <span className="min-w-0 grow [overflow-wrap:anywhere]">
              Set aside, close to your{" "}
              <Link
                href={`/recipe/${close.like.slug}`}
                className="text-foreground underline underline-offset-2"
              >
                {close.like.name}
              </Link>
              : {close.name}
              {close.site ? ` (${close.site})` : ""}, not counted.
            </span>
            <div className="w-full text-foreground">
              <ImportAnyway
                name={close.name}
                url={close.url}
                {...(close.anyway ? { anyway: close.anyway } : {})}
                disabled={line.live}
                onDecide={onAnyway}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The conversations still working, each a link to watch it. */
function WorkingList({ working }: { working: CuratorWaiting["working"] }) {
  if (working.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">Nothing is working now.</p>
    );
  }
  return (
    <ul
      className="flex flex-col overflow-hidden rounded-lg border border-border bg-card"
      data-testid="curator-working"
    >
      {working.map((run) => (
        <li
          key={run.run}
          className="flex min-w-0 items-start gap-3 border-t border-border px-3 py-2.5 first:border-t-0"
        >
          <LoaderCircle
            aria-hidden
            className="mt-0.5 size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none"
          />
          <div className="flex min-w-0 grow flex-col gap-0.5">
            <Link
              href={`/curator?run=${encodeURIComponent(run.run)}`}
              className="font-semibold underline-offset-2 hover:underline [overflow-wrap:anywhere]"
            >
              {run.ask || "(no words)"}
            </Link>
            <span className="font-mono text-xs text-muted-foreground">
              {runStateWords(run)}
              {run.model ? ` · ${run.model}` : ""} ·{" "}
              <span data-testid="curator-time">
                <When epoch={run.at} />
              </span>
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** What was decided in the last day, newest first. */
function DoneList({
  done,
  onRetry,
  error,
}: {
  done: WaitingDone[];
  /** 62k: a failed Import tried again (at its `retrySlug`, when taken). */
  onRetry: (entry: WaitingDone) => void;
  error?: string;
}) {
  if (done.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Nothing decided in the last day.
      </p>
    );
  }
  /* One live region for the list (not one per row): what is still on its
   * way, said once as it changes. */
  const queued = done.filter((entry) => entry.item.call.state === "queued");
  const failed = done.filter((entry) => entry.item.call.state === "failed");
  return (
    <>
      <p
        className="sr-only"
        aria-live="polite"
        data-testid="curator-done-status"
      >
        {queued.length > 0 ? `${queued.length} still importing. ` : ""}
        {failed.length > 0 ? `${failed.length} failed.` : ""}
      </p>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      <ul
        className="flex flex-col overflow-hidden rounded-lg border border-border bg-card"
        data-testid="curator-done"
      >
        {done.map((entry) => {
          const call = entry.item.call;
          return (
            <li
              key={`${entry.run}-${heldKey(entry.item)}`}
              data-testid="curator-done-row"
              data-state={call.state}
              className="flex min-w-0 flex-col gap-0.5 border-t border-border px-3 py-2.5 first:border-t-0"
            >
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-semibold [overflow-wrap:anywhere]">
                  {entry.item.name}
                </span>
                <span className="text-sm">{doneWords(entry)}</span>
              </span>
              <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                <span className="[overflow-wrap:anywhere]">“{entry.ask}”</span>
                {call.state === "applied" && call.appliedSlug && (
                  <Link
                    href={`/recipe/${call.appliedSlug}`}
                    className="text-foreground underline underline-offset-2"
                  >
                    Open it<span className="sr-only">: {entry.item.name}</span>
                  </Link>
                )}
                <Link
                  href={`/curator?run=${encodeURIComponent(entry.run)}`}
                  className="text-foreground underline underline-offset-2"
                >
                  Open its run
                  <span className="sr-only">: {entry.ask}</span>
                </Link>
              </span>
              {call.state === "failed" && call.tool === "recipe_import" && (
                <Button
                  type="button"
                  size="sm"
                  className="mt-1 min-h-8 self-start"
                  aria-label={
                    call.retrySlug
                      ? `Import ${entry.item.name} as ${call.retrySlug}`
                      : `Retry importing ${entry.item.name}`
                  }
                  onClick={() => onRetry(entry)}
                >
                  {call.retrySlug ? `Import as ${call.retrySlug}` : "Retry"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
