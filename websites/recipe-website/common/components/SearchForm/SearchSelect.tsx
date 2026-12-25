"use client";

import Link from "next/link";
import { useActionState, useId, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { Label } from "@discontent/component-library/components/ui/label";
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@discontent/component-library/components/ui/dialog";
import { cn } from "@discontent/component-library/lib/utils";
import { groupSlugFromName } from "../../controller/createGroupSlug";
import type { GroupFormState } from "../../controller/groupFormState";
import { appendSummary, type GroupChoice } from "../../util/groupChoices";
import { GroupPickerMenu } from "../GroupPicker";
import type { RereadTags } from "../../util/rereadTags";
import { RereadTagsDialog } from "../RereadTags";
import { addSlugs, hiddenCount, orderPicks, recipeCount } from "./selection";

/**
 * `/search`'s Select mode (65j): pick recipes off the results and make a
 * group of them, add them to one, or re-read their tags (71d). The editor's
 * page passes this in for a signed-in owner; the reader export never does, so
 * none of it renders there.
 *
 * The writes are the editor's own: `create` is the group form's action
 * (`createGroup` — the same parse, checks, commit and redirect as
 * `/group/new`), `addMany` appends through the curation seat's `setItems`.
 */
export interface SelectToGroup {
  /** Every group, newest first (the recipe page's picker list). */
  groups: readonly GroupChoice[];
  create: (
    state: GroupFormState | null,
    formData: FormData,
  ) => Promise<GroupFormState>;
  addMany: (
    group: string,
    recipes: string[],
  ) => Promise<
    | { ok: true; slug: string; name: string; added: number; skipped: number }
    | { error: string }
  >;
  /** 71d: read the picks' tags again, and save what is ticked. */
  reread: RereadTags;
}

/**
 * The sticky bar while Select is on: the count, Select all shown, Clear,
 * Re-read tags, Add to a group and Make a group; and, with two picked, the
 * pair's page on `/duplicates`, for a copy the list there doesn't find.
 */
export function SelectBar({
  select,
  slugs,
  setSlugs,
  onPage,
  results,
  settled,
  names,
  defaultName,
}: {
  select: SelectToGroup;
  slugs: string[];
  setSlugs: (next: (current: string[]) => string[]) => void;
  /** The cards on the page now, top to bottom (read when asked). */
  onPage: () => string[];
  /** Every result, in the results' order. */
  results: readonly string[];
  /** The results are in: what they leave out can be counted. */
  settled: boolean;
  /** Recipe names by slug, for the dialog's list. */
  names: ReadonlyMap<string, string>;
  defaultName: string;
}) {
  const [making, setMaking] = useState(false);
  /* What the dialog reads: the picks as they were when it opened. */
  const [rereading, setRereading] = useState<string[]>();
  const count = slugs.length;
  const hidden = settled ? hiddenCount(slugs, results) : 0;
  const ordered = () => orderPicks(slugs, onPage(), results);
  return (
    <div
      role="region"
      aria-label="Selection"
      data-testid="search-select-bar"
      className="sticky bottom-0 z-30 -mx-2 mt-4 flex flex-wrap items-center gap-2 border-t border-border bg-background px-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2"
    >
      <p
        role="status"
        className="mr-auto min-w-[6rem] font-mono text-sm tabular-nums"
        data-testid="search-select-count"
      >
        {count} selected
        {hidden > 0 && (
          <span className="text-muted-foreground">
            {" "}
            · {hidden} not in this search
          </span>
        )}
      </p>
      <Button
        type="button"
        variant="ghost"
        className="min-h-11"
        onClick={() => setSlugs((current) => addSlugs(current, onPage()))}
      >
        Select all shown
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="min-h-11"
        disabled={count === 0}
        onClick={() => setSlugs(() => [])}
      >
        Clear
      </Button>
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        disabled={count === 0}
        onClick={() => setRereading(ordered())}
        data-testid="search-select-reread"
      >
        Re-read tags
      </Button>
      <GroupPickerMenu
        groups={select.groups}
        label="Add to a group"
        heading={`Add ${recipeCount(count)} to`}
        size="default"
        triggerClassName="min-h-11"
        variant="outline"
        disabled={count === 0}
        testId="search-select-add"
        markAdded={false}
        pick={async (group) => {
          const answer = await select.addMany(group.slug, ordered());
          return "ok" in answer
            ? {
                ok: true,
                slug: answer.slug,
                name: answer.name,
                message: appendSummary(
                  answer.name,
                  answer.added,
                  answer.skipped,
                ),
              }
            : answer;
        }}
      />
      <Button
        type="button"
        className="min-h-11"
        disabled={count === 0}
        onClick={() => setMaking(true)}
        data-testid="search-select-make"
      >
        Make a group
      </Button>
      {count === 2 && (
        <Button asChild variant="outline" className="min-h-11">
          <Link
            href={`/duplicates?${new URLSearchParams({ keep: slugs[0], fold: slugs[1] })}`}
            prefetch={false}
            data-testid="search-select-twins"
          >
            Same recipe?
          </Link>
        </Button>
      )}
      {rereading && (
        <RereadTagsDialog
          slugs={rereading}
          reread={select.reread}
          onClose={() => setRereading(undefined)}
        />
      )}
      {making && (
        <MakeGroupDialog
          open={making}
          onOpenChange={setMaking}
          select={select}
          picks={ordered()}
          names={names}
          defaultName={defaultName}
        />
      )}
    </div>
  );
}

/** The dialog's starting state: nothing said yet. */
const NOTHING_SAID: GroupFormState = { message: "", errors: {} };

/**
 * "Make a group": a name (the query's), the slug it makes — editable, and a
 * taken one said before Create as well as after — and the picks it will hold,
 * in order. Create posts the group form's own fields to the group form's
 * own action, which commits and lands on the new group's page.
 */
function MakeGroupDialog({
  open,
  onOpenChange,
  select,
  picks,
  names,
  defaultName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  select: SelectToGroup;
  picks: string[];
  names: ReadonlyMap<string, string>;
  defaultName: string;
}) {
  const [state, dispatch, pending] = useActionState(
    select.create,
    NOTHING_SAID,
  );
  const [name, setName] = useState(defaultName);
  const [slug, setSlug] = useState("");
  const nameId = useId();
  const slugId = useId();
  const hintId = useId();
  const derived = groupSlugFromName(slug || name);
  const taken =
    derived !== "" && select.groups.some((group) => group.slug === derived);
  const nameErrors = state?.errors?.name;
  const slugErrors = state?.errors?.slug;
  const said =
    state?.message && state.message !== "Error parsing group"
      ? state.message
      : undefined;
  const itemErrors = state?.errors?.items;
  return (
    <DialogRoot open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="make-group-dialog" className="max-w-md">
        <DialogHeader>
          <DialogTitle>Make a group</DialogTitle>
          <DialogDescription>
            {recipeCount(picks.length)}, in the order below.
          </DialogDescription>
        </DialogHeader>
        <form action={dispatch} className="flex flex-col gap-4">
          <input type="hidden" name="kind" value="meal-plan" />
          {picks.map((recipe, index) => (
            <input
              key={recipe}
              type="hidden"
              name={`items[${index}].recipe`}
              value={recipe}
            />
          ))}
          <div className="flex flex-col gap-2">
            <Label htmlFor={nameId}>Name</Label>
            <Input
              id={nameId}
              name="name"
              value={name}
              required
              autoComplete="off"
              aria-invalid={nameErrors ? true : undefined}
              aria-describedby={nameErrors ? `${nameId}-errors` : undefined}
              onChange={(event) => setName(event.target.value)}
            />
            {nameErrors && (
              <p id={`${nameId}-errors`} className="text-sm text-destructive">
                {nameErrors[0]}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={slugId}>Slug</Label>
            <Input
              id={slugId}
              name="slug"
              value={slug}
              placeholder={groupSlugFromName(name) || "auto"}
              autoComplete="off"
              aria-describedby={hintId}
              aria-invalid={taken || slugErrors ? true : undefined}
              onChange={(event) => setSlug(event.target.value)}
            />
            <p
              id={hintId}
              aria-live="polite"
              className={cn(
                "text-sm",
                taken || slugErrors
                  ? "text-destructive"
                  : "text-muted-foreground",
              )}
              data-testid="make-group-slug-hint"
            >
              {taken
                ? `A group with slug "${derived}" already exists. Change the slug, or use Add to a group.`
                : slugErrors
                  ? slugErrors[0]
                  : `The group's page: /group/${derived || "…"}`}
            </p>
          </div>
          <ol className="m-0 flex max-h-40 list-decimal flex-col gap-0.5 overflow-y-auto pl-6 text-sm">
            {picks.map((recipe) => (
              <li key={recipe}>{names.get(recipe) ?? recipe}</li>
            ))}
          </ol>
          <div aria-live="polite" aria-atomic="true">
            {(said || itemErrors) && (
              <p className="text-sm text-destructive" role="alert">
                {said ?? itemErrors?.[0]}
              </p>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="min-h-11"
              disabled={pending || taken || picks.length === 0 || !name.trim()}
              data-testid="make-group-create"
            >
              {pending ? "Creating…" : "Create"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </DialogRoot>
  );
}
