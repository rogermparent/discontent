"use client";

/**
 * "Add nutrition" on the edit page (58b), the same panel pattern as "Add
 * grams" (51f), top to bottom:
 *
 * - **The label, live.** Worked out on the server from the form as it is
 *   (`surface.preview`), with the model's marked values laid in and marked
 *   ≈ — so the USDA seed never ships to the browser.
 * - **1 · From the bank**: what already counts, and the lines that don't
 *   and why.
 * - **2 · The model**: for what the bank lacks — an ingredient's nutrients
 *   per 100 g, what one piece weighs — one ingredient at a time. Each answer
 *   is marked "≈ Model" with Keep / Undo; a kept one may be saved to the
 *   bank with its own click (D12: never a bank write without it). These
 *   marks change nothing in the recipe, so they don't hold Save.
 * - **3 · Servings**: with no yield, the estimate (D4), and "Keep as the
 *   yield", which writes it into the Yield field — saved with the recipe,
 *   as any change to the form, and undoable here until then.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useStore } from "@tanstack/react-form";
import { Button } from "@discontent/component-library/components/Button";
import { cn } from "@discontent/component-library/lib/utils";
import type { NutritionPanelData } from "../../../util/nutritionLabel";
import type { NutritionMissing } from "../../../util/nutritionPanel";
import { NutritionFacts, useNutritionView } from "../../View/Nutrition";
import { useRecipeForm } from "../formContext";
import {
  nextNutritionMarkId,
  pendingOf,
  type NutritionMark,
  type NutritionState,
} from "./nutritionContext";

/** How long the panel keeps asking for a model's answers. */
const ASK_POLLS = 40;

/** The most ingredients one ask carries (the server's `NUTRITION_MAX_ASKS`); the rest wait for a second ask. */
const ASK_MAX = 30;

/** How long the form rests before the label is worked out again. */
const PREVIEW_DELAY_MS = 400;

const NEED_TEXT = {
  nutrients: "nutrients per 100 g",
  each: "what one piece weighs",
  both: "nutrients per 100 g and what one piece weighs",
} as const;

function valuesText(mark: NutritionMark): string {
  const parts: string[] = [];
  if (mark.per100g) {
    const p = mark.per100g;
    parts.push(
      `${p.kcal} kcal, fat ${p.fat} g, carbohydrate ${p.carbs} g, protein ${p.protein} g, sodium ${p.sodium} mg per 100 g`,
    );
  }
  if (mark.each) {
    parts.push(
      Object.entries(mark.each)
        .map(([word, grams]) => `one ${word} ${grams} g`)
        .join(", "),
    );
  }
  return parts.join("; ");
}

function MarkRow({
  mark,
  onKeep,
  onUndo,
  onSave,
}: {
  mark: NutritionMark;
  onKeep: () => void;
  onUndo: () => void;
  onSave: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  /* Keep goes once pressed: focus moves on to Save to the bank (55a: in an
   * effect after the commit, never right after an await). */
  const saveRef = useRef<HTMLButtonElement>(null);
  const keptHere = useRef(false);
  useEffect(() => {
    if (mark.kept && keptHere.current) {
      keptHere.current = false;
      saveRef.current?.focus();
    }
  }, [mark.kept]);
  return (
    <li
      className={cn(
        "flex flex-col gap-1.5 border-l-2 pl-2 text-sm",
        mark.saved ? "border-primary" : "border-warning",
      )}
      data-testid="nutrition-mark"
      data-kept={mark.kept ? "true" : "false"}
    >
      <p>
        <span className="mr-1 rounded-sm bg-muted px-1 font-mono text-xs">
          {mark.saved ? "Saved" : mark.kept ? "Kept · ≈ Model" : "≈ Model"}
        </span>
        <span className="font-medium">{mark.key}</span>
        {" — "}
        {valuesText(mark)}
      </p>
      {mark.why ? (
        <p className="text-xs text-muted-foreground">
          {mark.model ? `${mark.model}: ` : ""}
          {mark.why}
        </p>
      ) : null}
      {mark.saved ? (
        <p role="status">Saved: {mark.saved}.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {mark.kept ? (
            <Button
              ref={saveRef}
              size="sm"
              variant="default"
              className="max-sm:h-11"
              disabled={saving}
              aria-label={`Save to the bank: ${mark.key}`}
              onClick={async () => {
                setSaving(true);
                try {
                  await onSave();
                } finally {
                  setSaving(false);
                }
              }}
            >
              Save to the bank
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="max-sm:h-11"
              aria-label={`Keep the model's values for ${mark.key}`}
              onClick={() => {
                keptHere.current = true;
                onKeep();
              }}
            >
              Keep
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="max-sm:h-11"
            aria-label={`Undo the model's values for ${mark.key}`}
            onClick={onUndo}
          >
            Undo
          </Button>
        </div>
      )}
    </li>
  );
}

export function NutritionAddPanel({ state }: { state: NutritionState }) {
  const id = useId();
  const form = useRecipeForm();
  const { surface, marks, setMarks, yieldKept, setYieldKept, bumpYield } =
    state;
  const ingredients = useStore(form.store, (s) => s.values.ingredients);
  const instructions = useStore(form.store, (s) => s.values.instructions);
  const recipeYield = useStore(form.store, (s) => s.values.recipeYield);
  const tags = useStore(form.store, (s) => s.values.tags);
  const drink = useStore(form.store, (s) =>
    Object.values(s.values.drink ?? {}).some((value) => String(value).trim()),
  );
  const [label, setLabel] = useState<NutritionPanelData>();
  const [missing, setMissing] = useState<NutritionMissing>();
  const [previewNote, setPreviewNote] = useState<string>();
  const [working, setWorking] = useState(false);
  const [modelNote, setModelNote] = useState<string>();
  const [asking, setAsking] = useState<string>();
  const [saveNote, setSaveNote] = useState<string>();
  const [view, setView] = useNutritionView();
  const latest = useRef(0);
  const pending = pendingOf(marks);
  const pendingKey = JSON.stringify(pending);

  /* The label from the form as it is, after it rests a moment. */
  useEffect(() => {
    const request = ++latest.current;
    const timer = setTimeout(async () => {
      setWorking(true);
      try {
        const preview = await surface.preview(
          {
            ingredients,
            instructions: instructions as unknown[],
            recipeYield,
            tags,
            drink,
          },
          JSON.parse(pendingKey),
        );
        if (request !== latest.current) return;
        setLabel(preview.label);
        setMissing(preview.missing);
        setPreviewNote(preview.message);
      } catch (error) {
        if (request !== latest.current) return;
        setPreviewNote(
          `The label couldn't be worked out: ${error instanceof Error ? error.message : String(error)}`,
        );
      } finally {
        if (request === latest.current) setWorking(false);
      }
    }, PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [
    surface,
    ingredients,
    instructions,
    recipeYield,
    tags,
    drink,
    pendingKey,
  ]);

  /* The asks, less what a mark already answers. */
  const answered = new Set(marks.map((mark) => mark.key));
  const asks = (missing?.asks ?? []).filter((ask) => !answered.has(ask.key));

  const askModel = async () => {
    if (asks.length === 0) {
      setModelNote("Nothing left to ask.");
      return;
    }
    const batch = asks.slice(0, ASK_MAX);
    const left = asks.length - batch.length;
    const start = await surface.ask(batch);
    if (!start.job) {
      setModelNote(start.message ?? "The model wasn't asked.");
      return;
    }
    setAsking(start.model ?? surface.model ?? "the model");
    setModelNote(undefined);
    try {
      for (let poll = 0; poll < ASK_POLLS; poll++) {
        const outcome = await surface.result(start.job);
        if (outcome.pending) continue;
        if (!outcome.answers) {
          setModelNote(outcome.message ?? "No answer came back.");
          return;
        }
        const made: NutritionMark[] = [];
        const problems: string[] = [];
        for (const answer of outcome.answers) {
          const asked = batch.find((ask) => ask.key === answer.key);
          if (!asked) continue;
          if (answer.problem)
            problems.push(`${answer.key} (${answer.problem})`);
          if (!answer.per100g && !answer.each) continue;
          /* A piece's weight with no nutrients to weigh it by counts nothing. */
          if (asked.need === "both" && !answer.per100g) continue;
          made.push({
            id: nextNutritionMarkId(),
            key: answer.key,
            text: asked.text,
            ...(answer.per100g ? { per100g: answer.per100g } : {}),
            ...(answer.each ? { each: answer.each } : {}),
            ...(answer.why ? { why: answer.why } : {}),
            ...(outcome.model ? { model: outcome.model } : {}),
          });
        }
        setMarks((old) => [
          ...old.filter((mark) => !made.some((each) => each.key === mark.key)),
          ...made,
        ]);
        setModelNote(
          [
            `${made.length} estimated by ${outcome.model ?? "the model"}.`,
            outcome.readWith ? ` ${outcome.readWith}.` : "",
            problems.length ? ` Not answered: ${problems.join("; ")}.` : "",
            ...(outcome.warnings ?? []).map((warning) => ` ${warning}`),
            left
              ? ` ${left} ingredient${left === 1 ? " was" : "s were"} left for a second ask.`
              : "",
          ].join(""),
        );
        return;
      }
      setModelNote("The model is taking too long — look on the Jobs page.");
    } finally {
      setAsking(undefined);
    }
  };

  const save = async (mark: NutritionMark) => {
    const answer = await surface.saveToBank({
      key: mark.key,
      ...(mark.per100g ? { per100g: mark.per100g } : {}),
      ...(mark.each ? { each: mark.each } : {}),
    });
    if (answer.said) {
      setSaveNote(undefined);
      setMarks((old) =>
        old.map((each) =>
          each.id === mark.id ? { ...each, saved: answer.said } : each,
        ),
      );
    } else {
      setSaveNote(answer.message ?? "Nothing was saved.");
    }
  };

  const servings = label?.servings;
  const yieldText =
    servings && label
      ? `${servings.count} ${label.noun}${servings.count === 1 ? "" : "s"}`
      : undefined;
  const yieldStill =
    yieldKept && recipeYield === yieldKept.after ? yieldKept : undefined;
  const marked = marks.filter((mark) => !mark.kept && !mark.saved).length;
  const keptCount = marks.length - marked;

  const step =
    "flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0";
  const head = "font-mono text-xs font-semibold tracking-[0.06em] uppercase";

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3"
      data-testid="nutrition-add-panel"
    >
      <h3 id={`${id}-title`} className="text-base font-semibold">
        Add nutrition
      </h3>
      <div className={step}>
        {label ? (
          <NutritionFacts data={label} view={view} setView={setView} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {previewNote ??
              (working ? "Working the label out…" : "No ingredient lines yet.")}
          </p>
        )}
        <p className="sr-only" role="status" aria-live="polite">
          {working ? "Working the label out…" : ""}
        </p>
      </div>
      <div className={step}>
        <p className={head}>1 · From the bank</p>
        {label ? (
          <p className="text-sm" data-testid="nutrition-bank-step">
            {label.coverage.counted} of {label.coverage.of} line
            {label.coverage.of === 1 ? "" : "s"} counted from the bank (USDA
            built in, yours over it).
          </p>
        ) : null}
        {missing && (missing.asks.length || missing.left.length) ? (
          <ul
            className="flex flex-col gap-1 text-sm"
            data-testid="nutrition-missing"
          >
            {missing.asks.map((ask) => (
              <li key={`ask-${ask.key}`}>
                <span className="font-medium">{ask.text}</span> — {ask.why}
                {answered.has(ask.key) ? " (the model answered)" : ""}
              </li>
            ))}
            {missing.left.map((line) => (
              <li key={`left-${line.line}`}>
                <span className="font-medium">{line.text}</span> — {line.why}
              </li>
            ))}
          </ul>
        ) : missing ? (
          <p className="text-sm text-muted-foreground">
            Nothing missing: the bank has every line it can weigh.
          </p>
        ) : null}
      </div>
      <div className={step}>
        <p className={head}>2 · The model</p>
        <p className="text-sm text-muted-foreground">
          {surface.model
            ? `Only for what the bank lacks: one ingredient at a time on ${surface.model}, with the bank's nearest foods as its reference. Its values are checked (they must add up to their calories), marked ≈ until you keep them, and reach the bank only when you save them.`
            : (surface.unavailable ?? "No model is set up in this editor.")}
        </p>
        {asks.length ? (
          <p className="text-sm">
            To ask:{" "}
            {asks
              .map((ask) => `${ask.key} (${NEED_TEXT[ask.need]})`)
              .join("; ")}
            .
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="max-sm:h-11"
            disabled={!surface.model || asking !== undefined || !asks.length}
            onClick={() => void askModel()}
          >
            Ask the model for the missing
          </Button>
          {asking ? (
            <span className="text-sm" role="status">
              Asking {asking}…
            </span>
          ) : modelNote ? (
            <span className="text-sm" role="status">
              {modelNote}
            </span>
          ) : null}
        </div>
        {marks.length ? (
          <ul className="flex flex-col gap-2">
            {marks.map((mark) => (
              <MarkRow
                key={mark.id}
                mark={mark}
                onKeep={() =>
                  setMarks((old) =>
                    old.map((each) =>
                      each.id === mark.id ? { ...each, kept: true } : each,
                    ),
                  )
                }
                onUndo={() =>
                  setMarks((old) => old.filter((each) => each.id !== mark.id))
                }
                onSave={() => save(mark)}
              />
            ))}
          </ul>
        ) : null}
        {saveNote ? (
          <p className="text-sm" role="alert">
            {saveNote}
          </p>
        ) : null}
        {marks.length ? (
          <p
            className="font-mono text-sm tabular-nums"
            data-testid="nutrition-tally"
          >
            {keptCount} kept · {marked} marked to review
          </p>
        ) : null}
      </div>
      <div className={step}>
        <p className={head}>3 · Servings</p>
        {yieldStill ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span role="status">
              Yield set to “{yieldStill.after}”: it is saved with the recipe.
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="max-sm:h-11"
              onClick={() => {
                form.setFieldValue("recipeYield", yieldStill.before);
                setYieldKept(undefined);
                bumpYield();
              }}
            >
              Undo the yield
            </Button>
          </div>
        ) : servings?.estimate && yieldText ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span data-testid="nutrition-servings-estimate">
              {servings.how}. It is an estimate, never stored unless you keep
              it.
            </span>
            <Button
              size="sm"
              variant="outline"
              className="max-sm:h-11"
              onClick={() => {
                setYieldKept({ before: recipeYield, after: yieldText });
                form.setFieldValue("recipeYield", yieldText);
                bumpYield();
              }}
            >
              Keep as the yield
            </Button>
          </div>
        ) : servings ? (
          <p className="text-sm text-muted-foreground">
            {servings.how}, from the yield.
          </p>
        ) : null}
      </div>
    </section>
  );
}
