"use client";

import Link from "next/link";
import { useId, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent, Ref } from "react";
import { Check, Plus } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@discontent/component-library/components/ui/popover";
import { cn } from "@discontent/component-library/lib/utils";
import {
  GROUP_FILTER_THRESHOLD,
  filterGroupChoices,
  groupChoiceCount,
  type GroupChoice,
} from "../../util/groupChoices";
import { isKept, useAwayAdds } from "../../context/AwayAddsContext";

/** `addRecipeToGroup`'s answer (editor actions). */
export type AddToGroup = (
  group: string,
  recipe: string,
) => Promise<{ ok: true; slug: string; name: string } | { error: string }>;

/**
 * What a pick answers (65j): the group it went to, and the line to say when
 * the default "Added to …" isn't it ("Added 2 to Linzer · 1 already in it").
 */
export type GroupPickAnswer =
  | { ok: true; slug: string; name: string; message?: string }
  | { error: string };

/** `add`, saying it was another batch of what the plan had. */
const anotherBatch =
  (add: (group: GroupChoice) => Promise<GroupPickAnswer>) =>
  async (group: GroupChoice): Promise<GroupPickAnswer> => {
    const answer = await add(group);
    return "ok" in answer
      ? { ...answer, message: `Added another batch to ${answer.name}` }
      : answer;
  };

const noSubscription = () => () => {};

const itemClass =
  "flex min-h-11 w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60";

/**
 * The recipe page's "Add to plan" (51, Dg1): a button that opens the plans
 * (groups) this recipe may join — newest first, a filter past eight — and "New
 * plan…" at the bottom, which is the old `/group/new?recipe=` form. Picking one
 * adds the recipe at the end through a server action and says so in place, with
 * a link to the plan; one that already has it opens that plan instead (Dg2),
 * with "Add another batch" under it (R41).
 *
 * Without JavaScript the button stays the link it was (`/group/new`), since
 * the picker needs the client to run its action.
 */
export function GroupPicker({
  recipe,
  name = recipe,
  groups,
  add,
}: {
  recipe: string;
  /** The recipe's name, for an add kept until the editor is back. */
  name?: string;
  groups: readonly GroupChoice[];
  add: AddToGroup;
}) {
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  const newHref = `/group/new?recipe=${encodeURIComponent(recipe)}`;
  const adds = useAwayAdds();
  const pick = async (group: GroupChoice): Promise<GroupPickAnswer> => {
    const send = () => add(group.slug, recipe);
    if (!adds) return send();
    const change = {
      kind: "plan" as const,
      group: group.slug,
      groupName: group.name,
      recipe,
      name,
    };
    const answer = await adds.through(change, send);
    return isKept(answer)
      ? { ok: true, slug: group.slug, name: group.name, message: answer.kept }
      : answer;
  };

  if (!hydrated) {
    return (
      <Button asChild size="sm">
        <Link href={newHref}>Add to plan</Link>
      </Button>
    );
  }

  return (
    <GroupPickerMenu
      groups={groups}
      pick={pick}
      already={(group) => group.hasRecipe}
      /* Never kept for later: sent twice, it would be two batches. */
      again={adds?.away ? undefined : (group) => add(group.slug, recipe)}
      newHref={adds?.away ? undefined : newHref}
    />
  );
}

/**
 * The groups to pick from (51): the filter past eight, the rows and "New
 * plan…", walked with the arrow keys. In the picker's popover, and in the
 * installed app's own menu on a recipe (70i).
 */
export function GroupChoiceList({
  groups,
  pick,
  already,
  again,
  busy = false,
  newHref,
  heading = "Add to a plan",
  testId = "group-picker",
  ref,
}: {
  groups: readonly GroupChoice[];
  pick: (group: GroupChoice) => void;
  /** A group shown but not pickable: it opens that group instead. */
  already: (group: GroupChoice) => boolean;
  /** "Add another batch", under a group that has it already; none when absent. */
  again?: (group: GroupChoice) => void;
  /** A pick is being written. */
  busy?: boolean;
  /** The "New plan…" row; none when absent. */
  newHref?: string;
  /** The small heading over the rows. */
  heading?: string;
  testId?: string;
  ref?: Ref<HTMLDivElement>;
}) {
  const [query, setQuery] = useState("");
  const filterId = useId();
  const showFilter = groups.length > GROUP_FILTER_THRESHOLD;
  const shown = filterGroupChoices(groups, query);

  /* Arrow keys walk the filter and the rows; Home/End jump (Dg3). */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const all = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>("[data-picker-item]"),
    );
    if (all.length === 0) return;
    const at = all.indexOf(document.activeElement as HTMLElement);
    let next = at;
    if (event.key === "ArrowDown") next = at + 1 >= all.length ? 0 : at + 1;
    if (event.key === "ArrowUp") next = at <= 0 ? all.length - 1 : at - 1;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = all.length - 1;
    event.preventDefault();
    all[next]?.focus();
  };

  return (
    <div
      ref={ref}
      tabIndex={-1}
      className="flex min-h-0 flex-col gap-1 outline-none"
      onKeyDown={onKeyDown}
    >
      <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">
        {heading}
      </p>
      {showFilter && (
        <>
          <label htmlFor={filterId} className="sr-only">
            Filter plans
          </label>
          <Input
            id={filterId}
            data-picker-item
            value={query}
            placeholder="Filter plans"
            className="h-9 max-sm:h-11"
            autoComplete="off"
            onChange={(event) => setQuery(event.target.value)}
          />
        </>
      )}
      <ul className="flex min-h-0 flex-col overflow-y-auto" aria-label="Plans">
        {shown.map((group) => {
          const isIn = already(group);
          const body = (
            <>
              <span className="min-w-0 flex-1 truncate font-medium">
                {group.name}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {isIn ? "Already in it" : groupChoiceCount(group.itemCount)}
              </span>
              {isIn && <Check aria-hidden className="size-4 shrink-0" />}
            </>
          );
          return (
            <li key={group.slug}>
              {isIn ? (
                <>
                  <Link
                    href={`/group/${group.slug}`}
                    className={itemClass}
                    data-picker-item
                    data-testid={`${testId}-row`}
                    data-already="true"
                  >
                    {body}
                  </Link>
                  {again && (
                    <button
                      type="button"
                      className={cn(itemClass, "pl-4")}
                      aria-label={`Add another batch to ${group.name}`}
                      data-picker-item
                      data-testid={`${testId}-again`}
                      disabled={busy}
                      onClick={() => again(group)}
                    >
                      <Plus aria-hidden className="size-4 shrink-0" />
                      Add another batch
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  className={itemClass}
                  data-picker-item
                  data-testid={`${testId}-row`}
                  disabled={busy}
                  onClick={() => pick(group)}
                >
                  {body}
                </button>
              )}
            </li>
          );
        })}
        {shown.length === 0 && (
          <li className="px-2 py-2 text-sm text-muted-foreground">
            {groups.length === 0 ? "No plans yet." : "No plan has that name."}
          </li>
        )}
      </ul>
      {newHref && (
        <div className="border-t border-border pt-1">
          <Link
            href={newHref}
            className={cn(itemClass, "font-medium")}
            data-picker-item
            data-testid={`${testId}-new`}
          >
            <Plus aria-hidden className="size-4" />
            New plan…
          </Link>
        </div>
      )}
    </div>
  );
}

/**
 * The picker itself (51, shared by 65j's "Add to a plan" on `/search`): the
 * trigger, the popover of groups with its filter and arrow keys, and the
 * status line a pick leaves. `pick` does the write; `already` marks a group
 * that is shown but not pickable (it opens that group instead).
 */
export function GroupPickerMenu({
  groups,
  pick: write,
  already: isAlready = () => false,
  again,
  newHref,
  label = "Add to plan",
  heading = "Add to a plan",
  disabled = false,
  testId = "group-picker",
  triggerClassName,
  size = "sm",
  variant = "default",
  markAdded = true,
}: {
  groups: readonly GroupChoice[];
  pick: (group: GroupChoice) => Promise<GroupPickAnswer>;
  already?: (group: GroupChoice) => boolean;
  /** The write behind "Add another batch" on such a group; none when absent. */
  again?: (group: GroupChoice) => Promise<GroupPickAnswer>;
  /** The "New plan…" row; none when absent. */
  newHref?: string;
  /** The trigger's text. */
  label?: string;
  /** The small heading over the rows. */
  heading?: string;
  disabled?: boolean;
  /** The `data-testid` stem: `<stem>-trigger`, `<stem>-row`, `<stem>-result`. */
  testId?: string;
  triggerClassName?: string;
  size?: "sm" | "default";
  variant?: "default" | "outline";
  /**
   * Whether a group picked once then reads "Already in it" (the recipe
   * page's one recipe). Off for a selection, which may add more to it.
   */
  markAdded?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<GroupPickAnswer>();
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const listRef = useRef<HTMLDivElement>(null);

  const pick = async (group: GroupChoice, send = write) => {
    setBusy(true);
    setSaid(undefined);
    try {
      const answer = await send(group);
      setSaid(answer);
      if ("ok" in answer) {
        if (markAdded) {
          setAdded((current) => new Set(current).add(group.slug));
        }
        setOpen(false);
      }
    } catch {
      setSaid({
        error: "Couldn't reach the editor. Check the connection and try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) setSaid(undefined);
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            size={size}
            variant={variant}
            disabled={disabled}
            className={triggerClassName}
            data-testid={`${testId}-trigger`}
          >
            {label}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="flex max-h-[min(24rem,70vh)] w-80 max-w-[calc(100vw-2rem)] flex-col gap-1 p-2"
          data-testid={testId}
          onOpenAutoFocus={(event) => {
            /* The filter when there is one, else the first group. */
            event.preventDefault();
            const first =
              listRef.current?.querySelector<HTMLElement>("[data-picker-item]");
            first?.focus();
          }}
        >
          <GroupChoiceList
            ref={listRef}
            groups={groups}
            pick={(group) => void pick(group)}
            again={again && ((group) => void pick(group, anotherBatch(again)))}
            already={(group) => isAlready(group) || added.has(group.slug)}
            busy={busy}
            newHref={newHref}
            heading={heading}
            testId={testId}
          />
        </PopoverContent>
      </Popover>
      {said && (
        <p
          role="status"
          className={cn(
            "basis-full text-sm",
            "error" in said && "text-destructive",
          )}
          data-testid={`${testId}-result`}
        >
          {"ok" in said ? (
            <>
              {said.message ?? `Added to ${said.name}`} ·{" "}
              <Link href={`/group/${said.slug}`} className="underline">
                Open
              </Link>
            </>
          ) : (
            said.error
          )}
        </p>
      )}
    </>
  );
}
