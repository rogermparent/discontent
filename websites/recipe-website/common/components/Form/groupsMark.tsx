"use client";

/**
 * "Add groups from the source" in the forms (62n): the groups laid on the
 * form's lines, marked until kept or undone — Save writes them, nothing
 * before it does (Roger's standing rule: a change a model or an import made
 * is looked at before Save).
 *
 * - `GroupsMarkProvider` holds the mark above the form's keyed shell, so it
 *   outlives a remount (a fill, Edit with AI, a failed save).
 * - `GroupsFormBridge`, inside the shell, hands the provider the form: what
 *   its lists hold, and a way to set them — in place, with no remount, so
 *   nothing else typed (the picture inputs included) is touched.
 * - `useGroups` is the trigger's (`AddGroups`): lay a source's groups over
 *   the lists as they are now, and Undo.
 * - `GroupsMarkBar` sits at the top of the Ingredients and Steps sections
 *   while the list holds what the grouping left: who grouped it, the
 *   headings, Keep and Undo. An edit by hand drops the mark (the edit is
 *   the person's); Undo then takes out only the headings it put in.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useStore } from "@tanstack/react-form";
import { Button } from "@discontent/component-library/components/Button";
import type { Ingredient, InstructionEntry } from "../../controller/types";
import {
  applySourceGroups,
  headingName,
  type AppliedGroups,
  type SourceGroups,
} from "../../util/lineGroups";
import { useRecipeForm } from "./formContext";

export type GroupsPart = "ingredients" | "instructions";

interface PartMark<T> {
  before: T[];
  after: T[];
  headings: string[];
}

/** What a grouping changed in the form, and who read it. */
export interface GroupsMark {
  how: SourceGroups["how"];
  by: string;
  ingredients?: PartMark<Ingredient>;
  instructions?: PartMark<InstructionEntry>;
}

interface FormLists {
  ingredients: Ingredient[];
  instructions: InstructionEntry[];
}

interface FormAccess {
  read(): FormLists;
  set(part: "ingredients", value: Ingredient[]): void;
  set(part: "instructions", value: InstructionEntry[]): void;
}

interface GroupsSurface {
  mark?: GroupsMark;
  setMark(
    update: (mark: GroupsMark | undefined) => GroupsMark | undefined,
  ): void;
  /** The form mounted now (the bridge's), or none. */
  access(): FormAccess | undefined;
  /** The bridge hands its form over (and takes it back on unmount). */
  register(access: FormAccess | undefined): void;
}

const GroupsContext = createContext<GroupsSurface | undefined>(undefined);

/** Holds the mark above the shell; a new `resetKey` (a new import) clears it. */
export function GroupsMarkProvider({
  resetKey,
  children,
}: {
  resetKey?: string;
  children: ReactNode;
}) {
  const [held, setHeld] = useState<{ key?: string; mark?: GroupsMark }>({
    key: resetKey,
  });
  const current = useRef<FormAccess | undefined>(undefined);
  const access = useCallback(() => current.current, []);
  const register = useCallback((next: FormAccess | undefined) => {
    current.current = next;
  }, []);
  const mark = held.key === resetKey ? held.mark : undefined;
  const setMark = useCallback(
    (update: (mark: GroupsMark | undefined) => GroupsMark | undefined) =>
      setHeld((current) => ({
        key: resetKey,
        mark: update(current.key === resetKey ? current.mark : undefined),
      })),
    [resetKey],
  );
  const value = useMemo(
    () => ({ mark, setMark, access, register }),
    [mark, setMark, access, register],
  );
  return (
    <GroupsContext.Provider value={value}>{children}</GroupsContext.Provider>
  );
}

/** Inside the form's shell: lets the provider read and set the two lists. */
export function GroupsFormBridge() {
  const register = useContext(GroupsContext)?.register;
  const form = useRecipeForm();
  useEffect(() => {
    if (!register) return;
    register({
      read: () => ({
        ingredients: form.state.values.ingredients,
        instructions: form.state.values.instructions,
      }),
      set: (part: GroupsPart, value: Ingredient[] | InstructionEntry[]) =>
        form.setFieldValue(part, value as never),
    } as FormAccess);
    return () => register(undefined);
  }, [form, register]);
  return null;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** `lines` without the headings a grouping put in (an edit since kept). */
function withoutHeadings(
  part: GroupsPart,
  lines: readonly (Ingredient | InstructionEntry)[],
  headings: readonly string[],
): (Ingredient | InstructionEntry)[] {
  const names = new Set(headings);
  if (part === "ingredients") {
    return (lines as Ingredient[]).filter(
      (line) =>
        line.type !== "heading" || !names.has(headingName(line.ingredient)),
    );
  }
  return (lines as InstructionEntry[]).flatMap((entry) =>
    "instructions" in entry && names.has(entry.name) && !entry.choice
      ? entry.instructions
      : [entry],
  );
}

export interface UseGroups {
  /** A form to lay groups on is mounted. */
  ready: boolean;
  mark?: GroupsMark;
  /** The two lists as the form holds them now (for a job's draft). */
  read(): FormLists | undefined;
  /** Lay `groups` over the lists as they are now; marks what changed. */
  apply(groups: SourceGroups): AppliedGroups | undefined;
  /** Take the mark away; the groups stay (Save writes them). */
  keep(part?: GroupsPart): void;
  /** Put the lists back (an edit since: only the headings come out). */
  undo(part?: GroupsPart): void;
}

export function useGroups(): UseGroups {
  const surface = useContext(GroupsContext);
  const mark = surface?.mark;
  const read = useCallback(() => surface?.access()?.read(), [surface]);
  const apply = useCallback(
    (groups: SourceGroups) => {
      const access = surface?.access();
      if (!surface || !access) return undefined;
      const now = access.read();
      const applied = applySourceGroups(now, groups);
      if (!applied.changed) return applied;
      const next: GroupsMark = { how: groups.how, by: groups.by };
      if (
        applied.ingredients.status === "grouped" &&
        applied.ingredients.list
      ) {
        access.set("ingredients", applied.ingredients.list);
        next.ingredients = {
          before: now.ingredients,
          after: applied.ingredients.list,
          headings: applied.ingredients.headings,
        };
      }
      if (applied.steps.status === "grouped" && applied.steps.list) {
        access.set("instructions", applied.steps.list);
        next.instructions = {
          before: now.instructions,
          after: applied.steps.list,
          headings: applied.steps.headings,
        };
      }
      surface.setMark(() => next);
      return applied;
    },
    [surface],
  );
  const keep = useCallback(
    (part?: GroupsPart) =>
      surface?.setMark((current) => {
        if (!current || !part) return undefined;
        const rest = { ...current, [part]: undefined };
        return rest.ingredients || rest.instructions ? rest : undefined;
      }),
    [surface],
  );
  const undo = useCallback(
    (part?: GroupsPart) => {
      const access = surface?.access();
      if (!surface || !access || !mark) return;
      const now = access.read();
      for (const each of ["ingredients", "instructions"] as const) {
        if (part && each !== part) continue;
        const held = mark[each];
        if (!held) continue;
        const current = now[each];
        const back = same(current, held.after)
          ? held.before
          : withoutHeadings(each, current, held.headings);
        access.set(each as "ingredients", back as Ingredient[]);
      }
      keep(part);
    },
    [surface, mark, keep],
  );
  return {
    ready: !!surface,
    ...(mark ? { mark } : {}),
    read,
    apply,
    keep,
    undo,
  };
}

/** "the page's recipe card (WP Recipe Maker)", "local model qwen3:8b". */
export function groupsByWords(mark: Pick<GroupsMark, "how" | "by">): string {
  return mark.how === "card"
    ? `the page's recipe card${mark.by && !/^the /.test(mark.by) ? ` (${mark.by})` : ""}`
    : mark.by;
}

/** At the top of Ingredients or Steps while the list holds the grouping. */
export function GroupsMarkBar({ part }: { part: GroupsPart }) {
  const surface = useContext(GroupsContext);
  const { keep, undo } = useGroups();
  const form = useRecipeForm();
  const held = surface?.mark?.[part];
  const after = useMemo(
    () => (held ? JSON.stringify(held.after) : undefined),
    [held],
  );
  const holds = useStore(form.store, (state) =>
    after === undefined ? false : JSON.stringify(state.values[part]) === after,
  );
  if (!surface?.mark || !held || !holds) return null;
  const what = part === "ingredients" ? "ingredients" : "steps";
  return (
    <div
      role="status"
      className="flex flex-wrap items-start gap-x-4 gap-y-2 rounded-r-md border-l-2 border-warning bg-muted px-3 py-2 text-sm"
      data-testid={`groups-mark-${part}`}
      data-how={surface.mark.how}
    >
      <p className="min-w-0 flex-1 basis-64">
        <b className="font-semibold">
          {surface.mark.how === "card"
            ? "Groups from the source:"
            : `Grouped by ${surface.mark.by}:`}
        </b>{" "}
        {held.headings.join(", ")}.{" "}
        <span className="text-muted-foreground">
          {surface.mark.how === "card"
            ? `Read from ${groupsByWords(surface.mark)}; no line was changed.`
            : "The headings are the page's words, placed by the model — check them; no line was changed."}
        </span>
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          aria-label={`Keep the ${what} groups`}
          onClick={() => keep(part)}
        >
          Keep
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="max-sm:h-11"
          aria-label={`Undo the ${what} groups`}
          onClick={() => undo(part)}
        >
          Undo
        </Button>
      </div>
    </div>
  );
}
