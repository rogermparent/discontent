"use client";

/**
 * What the edit page's "Add nutrition" (58b) can do, handed to the
 * Ingredients section by the page that has it (only the edit page does):
 * who "Ask the model for the missing" asks (or why nobody), and the
 * page's actions — the label worked out on the server from the form as it
 * is, the model's job, and "Save to the bank". Without a provider the
 * section has no "Add nutrition".
 *
 * **The state is the page's**, held here above the form's keyed shell, as
 * the gram marks are (51f review finding 2): "Edit with AI" or a fill
 * remounts the form, and the model's marked values, and a yield kept from
 * the estimate, stay.
 *
 * Types only from the bank's modules: nothing here ships the USDA seed.
 */
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import type { Ingredient } from "../../../controller/types";
import type { EachGrams, Per100g } from "../../../util/nutritionBank";
import type { NutritionPanelData } from "../../../util/nutritionLabel";
import type {
  NutritionAsk,
  NutritionMissing,
} from "../../../util/nutritionPanel";

/** The form's values the label is worked out from. */
export interface NutritionPreviewInput {
  ingredients: Ingredient[];
  instructions: unknown[];
  recipeYield: string;
  tags: string[];
  /** Any drink field set: the label is per drink. */
  drink: boolean;
}

/** A model's values laid over the bank on this page, not saved to it yet. */
export interface NutritionPending {
  key: string;
  per100g?: Per100g;
  each?: EachGrams;
}

export interface NutritionPreview {
  label?: NutritionPanelData;
  missing?: NutritionMissing;
  message?: string;
}

export interface NutritionAskStart {
  job?: string;
  /** Who was asked, for "Asking …". */
  model?: string;
  message?: string;
}

export interface NutritionAskAnswer {
  key: string;
  per100g?: Per100g;
  each?: EachGrams;
  why?: string;
  problem?: string;
}

export interface NutritionAskOutcome {
  pending?: true;
  answers?: NutritionAskAnswer[];
  model?: string;
  /** 61b: who read it and why ("Read with Claude (…) — GPU busy: …"). */
  readWith?: string;
  warnings?: string[];
  message?: string;
}

export interface NutritionSaved {
  /** The key saved, and the commit's words: "gochujang, 195 kcal per 100 g". */
  key?: string;
  said?: string;
  message?: string;
}

export interface NutritionSurface {
  /** Who the model step asks ("qwen3.5:9b (local)"). */
  model?: string;
  /** Why it is off, when no model is set up. */
  unavailable?: string;
  /** The label from the form as it is, with these values laid over the bank. */
  preview: (
    input: NutritionPreviewInput,
    pending: NutritionPending[],
  ) => Promise<NutritionPreview>;
  /** Start asking about these ingredients. */
  ask: (asks: NutritionAsk[]) => Promise<NutritionAskStart>;
  /** One wait for the answers. */
  result: (job: string) => Promise<NutritionAskOutcome>;
  /** "Save to the bank": one ingredient's kept values, one commit. */
  saveToBank: (input: NutritionPending) => Promise<NutritionSaved>;
}

/** One answer of the model's, marked on the panel until kept or undone. */
export interface NutritionMark {
  id: string;
  key: string;
  /** A line naming it. */
  text: string;
  per100g?: Per100g;
  each?: EachGrams;
  why?: string;
  /** Who answered. */
  model?: string;
  /** Kept: "Save to the bank" may write it. */
  kept?: boolean;
  /** Saved to the bank: what the commit said. */
  saved?: string;
}

/** A yield written from the servings estimate, with what it replaced. */
export interface YieldKept {
  before: string;
  after: string;
}

export interface NutritionState {
  surface: NutritionSurface;
  marks: readonly NutritionMark[];
  setMarks: Dispatch<SetStateAction<readonly NutritionMark[]>>;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  yieldKept?: YieldKept;
  setYieldKept: Dispatch<SetStateAction<YieldKept | undefined>>;
  /** Bumped when the panel writes the yield: the Yield editor remounts to show it. */
  yieldVersion: number;
  bumpYield: () => void;
}

const NutritionContext = createContext<NutritionState | undefined>(undefined);

export function NutritionProvider({
  surface,
  children,
}: {
  surface?: NutritionSurface;
  children: ReactNode;
}) {
  const [marks, setMarks] = useState<readonly NutritionMark[]>([]);
  const [open, setOpen] = useState(false);
  const [yieldKept, setYieldKept] = useState<YieldKept>();
  const [yieldVersion, setYieldVersion] = useState(0);
  const value = useMemo<NutritionState | undefined>(
    () =>
      surface
        ? {
            surface,
            marks,
            setMarks,
            open,
            setOpen,
            yieldKept,
            setYieldKept,
            yieldVersion,
            bumpYield: () => setYieldVersion((version) => version + 1),
          }
        : undefined,
    [surface, marks, open, yieldKept, yieldVersion],
  );
  return (
    <NutritionContext.Provider value={value}>
      {children}
    </NutritionContext.Provider>
  );
}

/** The edit page's "Add nutrition", or none. */
export function useNutrition(): NutritionState | undefined {
  return useContext(NutritionContext);
}

/** A key for the Yield editor: changes when Add nutrition writes the yield. */
export function useYieldVersion(): number {
  return useContext(NutritionContext)?.yieldVersion ?? 0;
}

let marksMade = 0;

/** A mark's own id. */
export function nextNutritionMarkId(): string {
  marksMade += 1;
  return `nutrition-${marksMade}`;
}

/** The values the preview lays over the bank: every mark not saved yet. */
export function pendingOf(marks: readonly NutritionMark[]): NutritionPending[] {
  return marks
    .filter((mark) => !mark.saved)
    .map((mark) => ({
      key: mark.key,
      ...(mark.per100g ? { per100g: mark.per100g } : {}),
      ...(mark.each ? { each: mark.each } : {}),
    }));
}
