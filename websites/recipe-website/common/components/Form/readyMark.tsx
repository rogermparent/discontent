"use client";

/**
 * "Get ready to cook" in the forms (65i): the estimated prep and cook times
 * and the steps' suggested uses, laid in the form in place — no remount, so
 * nothing else typed is touched — and marked until Save (Roger's rule:
 * every model-made change is looked at before Save). The groups ride on
 * 62n's own mark (`groupsMark.tsx`: Keep and Undo in each section).
 *
 * - `ReadyMarkProvider` holds the mark above the form's keyed shell, so it
 *   outlives a remount (a fill, Edit with AI, a failed save).
 * - `ReadyFormBridge`, inside the shell, hands the provider the form: its
 *   values, and a way to set the times.
 * - `useReady` is the strip's (`ReadyToCook`): read the form, lay the times
 *   and the uses, Undo.
 * - `useReadyMark` is the form's: the Times section draws a tape per field
 *   that still holds its estimate (`ReadyEstimatedMarks` in `index.tsx`),
 *   and the Steps section offers each suggested `uses` (accept or dismiss,
 *   as a fill's are).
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
import type { SuggestedUses } from "../../util/usesSuggestions";
import { useDraftPart } from "./draftParts";
import { useRecipeForm, type RecipeFormValues } from "./formContext";
import { GroupsMarkProvider } from "./groupsMark";

export type ReadyTimeField = "prepTime" | "cookTime";

/** What "Get ready to cook" laid in the form, besides the groups. */
export interface ReadyMark {
  /** The estimated times, while the fields hold them. */
  times?: {
    values: Partial<Record<ReadyTimeField, number>>;
    /** What each field held before. */
    before: Partial<Record<ReadyTimeField, number>>;
    basis: string;
    model: string;
  };
  /** The steps' suggested uses: offered under each step. */
  uses?: SuggestedUses;
}

interface ReadyAccess {
  read(): RecipeFormValues;
  setTime(field: ReadyTimeField, minutes: number): void;
}

interface ReadySurface {
  mark?: ReadyMark;
  setMark(update: (mark: ReadyMark | undefined) => ReadyMark | undefined): void;
  access(): ReadyAccess | undefined;
  register(access: ReadyAccess | undefined): void;
}

const ReadyContext = createContext<ReadySurface | undefined>(undefined);

/** Holds the mark above the shell; a new `resetKey` (a new import) clears it. */
export function ReadyMarkProvider({
  resetKey,
  children,
}: {
  resetKey?: string;
  children: ReactNode;
}) {
  const [held, setHeld] = useState<{ key?: string; mark?: ReadyMark }>({
    key: resetKey,
  });
  const current = useRef<ReadyAccess | undefined>(undefined);
  const access = useCallback(() => current.current, []);
  const register = useCallback((next: ReadyAccess | undefined) => {
    current.current = next;
  }, []);
  const mark = held.key === resetKey ? held.mark : undefined;
  const setMark = useCallback(
    (update: (mark: ReadyMark | undefined) => ReadyMark | undefined) =>
      setHeld((now) => ({
        key: resetKey,
        mark: update(now.key === resetKey ? now.mark : undefined),
      })),
    [resetKey],
  );
  /* 70d: a draft keeps the mark. */
  useDraftPart(
    "ready",
    mark,
    useCallback(
      (kept: unknown) => setMark(() => kept as ReadyMark | undefined),
      [setMark],
    ),
  );
  const value = useMemo(
    () => ({ mark, setMark, access, register }),
    [mark, setMark, access, register],
  );
  return (
    <ReadyContext.Provider value={value}>{children}</ReadyContext.Provider>
  );
}

/** Inside the form's shell: lets the provider read the form and set a time. */
export function ReadyFormBridge() {
  const register = useContext(ReadyContext)?.register;
  const form = useRecipeForm();
  useEffect(() => {
    if (!register) return;
    register({
      read: () => form.state.values,
      setTime: (field, minutes) => form.setFieldValue(field, minutes),
    });
    return () => register(undefined);
  }, [form, register]);
  return null;
}

export interface UseReady {
  /** A form to lay the proposal on is mounted. */
  ready: boolean;
  mark?: ReadyMark;
  /** The form's values now (for a job's draft). */
  read(): RecipeFormValues | undefined;
  /**
   * Set the estimated times on the fields still empty — held again to the
   * total rule against the form's total now (`dropped`, with why) — and
   * offer the uses; marks them.
   */
  lay(proposal: {
    times?: {
      values: Partial<Record<ReadyTimeField, number>>;
      basis: string;
      model: string;
    };
    uses?: SuggestedUses;
  }): { times: ReadyTimeField[]; dropped: ReadyTimeDrop[] };
  /** Put the times still holding the estimate back, and drop the offers. */
  undo(): { times: ReadyTimeField[] };
}

/** An estimated time not laid: the total typed meanwhile is shorter. */
export interface ReadyTimeDrop {
  field: ReadyTimeField;
  why: string;
}

/**
 * 45b's total rule against the form as it is now (65i review): the total
 * may have been typed while the job ran, and an estimate longer than it
 * would make the times contradict each other.
 */
export function readyTimeClash(
  field: ReadyTimeField,
  value: number,
  totalTime: number | undefined,
): string | undefined {
  const total = typeof totalTime === "number" && totalTime > 0 ? totalTime : 0;
  if (!total || value <= total) return undefined;
  return `the total (${total} min) is shorter than the estimated ${field === "prepTime" ? "prep" : "cook"} time (${value} min)`;
}

export function useReady(): UseReady {
  const surface = useContext(ReadyContext);
  const mark = surface?.mark;
  const read = useCallback(() => surface?.access()?.read(), [surface]);
  const lay = useCallback<UseReady["lay"]>(
    ({ times, uses }) => {
      const access = surface?.access();
      if (!surface || !access) return { times: [], dropped: [] };
      const now = access.read();
      const set: ReadyTimeField[] = [];
      const dropped: ReadyTimeDrop[] = [];
      const values: Partial<Record<ReadyTimeField, number>> = {};
      const before: Partial<Record<ReadyTimeField, number>> = {};
      for (const field of ["prepTime", "cookTime"] as const) {
        const value = times?.values[field];
        if (value === undefined || (now[field] ?? 0) > 0) continue;
        const why = readyTimeClash(field, value, now.totalTime);
        if (why) {
          dropped.push({ field, why });
          continue;
        }
        before[field] = now[field] ?? 0;
        values[field] = value;
        access.setTime(field, value);
        set.push(field);
      }
      surface.setMark(() => ({
        ...(set.length && times
          ? {
              times: {
                values,
                before,
                basis: times.basis,
                model: times.model,
              },
            }
          : {}),
        ...(uses?.steps.length ? { uses } : {}),
      }));
      return { times: set, dropped };
    },
    [surface],
  );
  const undo = useCallback<UseReady["undo"]>(() => {
    const access = surface?.access();
    const done: ReadyTimeField[] = [];
    if (surface && access && mark?.times) {
      const now = access.read();
      for (const [field, value] of Object.entries(mark.times.values) as [
        ReadyTimeField,
        number,
      ][]) {
        if (now[field] !== value) continue;
        access.setTime(field, mark.times.before[field] ?? 0);
        done.push(field);
      }
    }
    surface?.setMark(() => undefined);
    return { times: done };
  }, [surface, mark]);
  return {
    ready: !!surface,
    ...(mark ? { mark } : {}),
    read,
    lay,
    undo,
  };
}

/** The mark the form draws (none outside a provider). */
export function useReadyMark(): ReadyMark | undefined {
  return useContext(ReadyContext)?.mark;
}

/**
 * 62n's groups mark and 65i's ready mark together, as the create and edit
 * forms hold them (one key resets both).
 */
export function FormMarksProvider({
  resetKey,
  children,
}: {
  resetKey?: string;
  children: ReactNode;
}) {
  return (
    <GroupsMarkProvider resetKey={resetKey}>
      <ReadyMarkProvider resetKey={resetKey}>{children}</ReadyMarkProvider>
    </GroupsMarkProvider>
  );
}
