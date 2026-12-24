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
 *   headings, Keep and Undo. An edit by hand hides the bar (the edit is
 *   the person's); Undo then takes out only the headings it put in and puts
 *   the lines it moved back in their order (62n review 3).
 * - `useGroupsRevision` changes whenever a grouping sets a list, so a view
 *   with its own copy of the list (Edit as text) starts again from it
 *   (62n review 4).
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
import { useDraftPart } from "./draftParts";
import { useRecipeForm } from "./formContext";
import { sectionAnchor } from "./sections";

export type GroupsPart = "ingredients" | "instructions";

interface PartMark<T> {
  before: T[];
  after: T[];
  headings: string[];
  /** The grouping moved lines under their groups (the order differed). */
  moved: boolean;
}

/** What a grouping changed in the form, and who read it. */
export interface GroupsMark {
  how: SourceGroups["how"];
  by: string;
  ingredients?: PartMark<Ingredient>;
  instructions?: PartMark<InstructionEntry>;
  /** The lists taken out of the mark, and how (Keep, or Undo). */
  settled?: Partial<Record<GroupsPart, "kept" | "undone">>;
}

/** The mark with `parts` taken out as `how`; none once nothing is left. */
function settle(
  mark: GroupsMark | undefined,
  parts: readonly GroupsPart[],
  how: "kept" | "undone",
): GroupsMark | undefined {
  if (!mark) return undefined;
  const next: GroupsMark = { ...mark, settled: { ...mark.settled } };
  for (const part of parts) {
    if (!next[part]) continue;
    delete next[part];
    next.settled![part] = how;
  }
  return next;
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
  /** Counts the times a grouping set a list (apply, undo). */
  revision: number;
  bump(): void;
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
  const [revision, setRevision] = useState(0);
  const bump = useCallback(() => setRevision((count) => count + 1), []);
  const mark = held.key === resetKey ? held.mark : undefined;
  const setMark = useCallback(
    (update: (mark: GroupsMark | undefined) => GroupsMark | undefined) =>
      setHeld((current) => ({
        key: resetKey,
        mark: update(current.key === resetKey ? current.mark : undefined),
      })),
    [resetKey],
  );
  /* 70d: a draft keeps the mark, and a list with its own copy starts again. */
  useDraftPart(
    "groups",
    mark,
    useCallback(
      (kept: unknown) => {
        setMark(() => kept as GroupsMark | undefined);
        bump();
      },
      [setMark, bump],
    ),
  );
  const value = useMemo(
    () => ({ mark, revision, bump, setMark, access, register }),
    [mark, revision, bump, setMark, access, register],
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

/**
 * `lines` with the ones `before` has put back in `before`'s order: a line
 * is found by identity (a grouping keeps each line object as it is), else
 * by an equal unused one; lines not found (edited or added by hand since)
 * keep their places. `whole`: every line was found.
 */
export function restoreOrder<T>(
  lines: readonly T[],
  before: readonly T[],
): { list: T[]; whole: boolean } {
  const used = new Set<number>();
  const found: (number | undefined)[] = lines.map(() => undefined);
  lines.forEach((line, index) => {
    const at = before.findIndex((each, j) => !used.has(j) && each === line);
    if (at >= 0) {
      used.add(at);
      found[index] = at;
    }
  });
  lines.forEach((line, index) => {
    if (found[index] !== undefined) return;
    const at = before.findIndex((each, j) => !used.has(j) && same(each, line));
    if (at >= 0) {
      used.add(at);
      found[index] = at;
    }
  });
  const slots = found.flatMap((at, index) => (at === undefined ? [] : [index]));
  const inOrder = [...slots].sort((a, b) => found[a]! - found[b]!);
  const list = [...lines];
  slots.forEach((slot, k) => {
    list[slot] = lines[inOrder[k]];
  });
  return {
    list,
    whole: slots.length === lines.length && lines.length === before.length,
  };
}

/** What an Undo did. */
export interface GroupsUndone {
  /** The lists whose groups came out. */
  parts: GroupsPart[];
  /** Lists a grouping had reordered whose lines changed by hand since: those keep their places. */
  orderKept: GroupsPart[];
}

export interface UseGroups {
  /** A form to lay groups on is mounted. */
  ready: boolean;
  mark?: GroupsMark;
  /** The two lists as the form holds them now (for a job's draft). */
  read(): FormLists | undefined;
  /** Lay `groups` over the lists as they are now; marks what changed. */
  apply(groups: SourceGroups): AppliedGroups | undefined;
  /** Take a list's mark away; its groups stay (Save writes them). With no part, the whole mark goes. */
  keep(part?: GroupsPart): void;
  /**
   * Put the lists still marked back (an edit since: only the headings come
   * out, and the lines it moved go back in order); says what it did.
   */
  undo(part?: GroupsPart): GroupsUndone;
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
          moved: applied.ingredients.moved,
        };
      }
      if (applied.steps.status === "grouped" && applied.steps.list) {
        access.set("instructions", applied.steps.list);
        next.instructions = {
          before: now.instructions,
          after: applied.steps.list,
          headings: applied.steps.headings,
          moved: applied.steps.moved,
        };
      }
      surface.setMark(() => next);
      surface.bump();
      return applied;
    },
    [surface],
  );
  const keep = useCallback(
    (part?: GroupsPart) =>
      surface?.setMark((current) =>
        part ? settle(current, [part], "kept") : undefined,
      ),
    [surface],
  );
  const undo = useCallback(
    (part?: GroupsPart): GroupsUndone => {
      const done: GroupsUndone = { parts: [], orderKept: [] };
      const access = surface?.access();
      if (!surface || !access || !mark) return done;
      const now = access.read();
      for (const each of ["ingredients", "instructions"] as const) {
        if (part && each !== part) continue;
        const held = mark[each];
        if (!held) continue;
        const current = now[each];
        let back: (Ingredient | InstructionEntry)[];
        if (same(current, held.after)) {
          back = held.before;
        } else {
          /* Edited since: the headings out, the moved lines back in order
           * (62n review 3); a line changed by hand keeps its place. */
          const restored = restoreOrder<Ingredient | InstructionEntry>(
            withoutHeadings(each, current, held.headings),
            held.before,
          );
          back = restored.list;
          if (held.moved && !restored.whole) done.orderKept.push(each);
        }
        access.set(each as "ingredients", back as Ingredient[]);
        done.parts.push(each);
      }
      if (done.parts.length > 0) surface.bump();
      surface.setMark((current) => settle(current, done.parts, "undone"));
      return done;
    },
    [surface, mark],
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

/** Changes whenever a grouping sets a list (0 with no provider). */
export function useGroupsRevision(): number {
  return useContext(GroupsContext)?.revision ?? 0;
}

/**
 * Focus a form section's heading — where focus goes when the bar it was
 * in goes away (62n review 6). A heading takes focus with `tabindex=-1`.
 */
function focusSectionHeading(part: GroupsPart): void {
  const heading = document
    .getElementById(
      sectionAnchor(part === "ingredients" ? "ingredients" : "steps"),
    )
    ?.querySelector("h2");
  if (!heading) return;
  if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
  heading.focus();
}

/** "the page's recipe card (WP Recipe Maker)", "local model qwen3:8b". */
export function groupsByWords(mark: Pick<GroupsMark, "how" | "by">): string {
  if (mark.how === "card") {
    return `the page's recipe card${mark.by && !/^the /.test(mark.by) ? ` (${mark.by})` : ""}`;
  }
  /* 65i: read from the recipe's own steps, by code or by a model. */
  if (mark.how === "steps") return "the recipe's own steps";
  return mark.by;
}

/** The bar's lead and note for each way the groups were read. */
function barWords(mark: Pick<GroupsMark, "how" | "by">): {
  lead: string;
  note: string;
} {
  switch (mark.how) {
    case "card":
      return {
        lead: "Groups from the source:",
        note: `Read from ${groupsByWords(mark)}; no line was changed.`,
      };
    case "steps":
      return {
        lead: "Groups from the steps:",
        note: "Read by code from the parts the steps open; no line was changed.",
      };
    case "steps-model":
      return {
        lead: `Grouped by ${mark.by}:`,
        note: "The model read the parts from the recipe's own steps — check them; no line was changed.",
      };
    default:
      return {
        lead: `Grouped by ${mark.by}:`,
        note: "The headings are the page's words, placed by the model — check them; no line was changed.",
      };
  }
}

/** At the top of Ingredients or Steps while the list holds the grouping. */
export function GroupsMarkBar({ part }: { part: GroupsPart }) {
  const surface = useContext(GroupsContext);
  const { keep, undo } = useGroups();
  const form = useRecipeForm();
  /* Keep and Undo take the bar away: focus goes to the section's heading
   * once React has committed that (the 55a counter-and-effect pattern). */
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    if (focusTick === 0) return;
    focusSectionHeading(part);
  }, [focusTick, part]);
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
  const words = barWords(surface.mark);
  return (
    <div
      role="group"
      aria-label={`Groups added to the ${what}`}
      className="flex flex-wrap items-start gap-x-4 gap-y-2 rounded-r-md border-l-2 border-warning bg-muted px-3 py-2 text-sm"
      data-testid={`groups-mark-${part}`}
      data-how={surface.mark.how}
    >
      <p className="min-w-0 flex-1 basis-64">
        <b className="font-semibold">{words.lead}</b> {held.headings.join(", ")}
        . <span className="text-muted-foreground">{words.note}</span>
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          aria-label={`Keep the ${what} groups`}
          onClick={() => {
            keep(part);
            setFocusTick((count) => count + 1);
          }}
        >
          Keep
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="max-sm:h-11"
          aria-label={`Undo the ${what} groups`}
          onClick={() => {
            undo(part);
            setFocusTick((count) => count + 1);
          }}
        >
          Undo
        </Button>
      </div>
    </div>
  );
}
