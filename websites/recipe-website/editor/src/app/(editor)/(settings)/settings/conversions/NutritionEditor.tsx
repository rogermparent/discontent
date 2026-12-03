"use client";

/**
 * The nutrition bank's editor (58b): your entries over USDA's SR Legacy —
 * names the seed lacks as "Yours", built-ins you changed as "Changed (was
 * N kcal)" with Reset — and Add: a name with its nutrients per 100 g, and
 * optionally what one piece weighs. The values are checked on the server
 * (`setNutrition`, D7: in range, adding up to their calories); each change
 * is one commit to `conversions/nutrition.json`. The seed's own 757 keys
 * aren't listed: they never ship to the browser.
 */
import { useId, useState } from "react";
import { Button } from "@discontent/component-library/components/Button";
import { Input } from "@discontent/component-library/components/ui/input";
import type { NutritionBankRow } from "recipe-editor/controller/curation/conversions";
import {
  resetNutritionAction,
  setNutritionAction,
  type NutritionAnswer,
} from "./conversionsActions";

/** The fields of the Add form, in label order. */
const FIELDS = [
  { key: "kcal", label: "Calories", unit: "kcal" },
  { key: "fat", label: "Fat", unit: "g" },
  { key: "satFat", label: "Saturated fat", unit: "g" },
  { key: "cholesterol", label: "Cholesterol", unit: "mg" },
  { key: "sodium", label: "Sodium", unit: "mg" },
  { key: "carbs", label: "Carbohydrate", unit: "g" },
  { key: "fiber", label: "Fiber", unit: "g" },
  { key: "sugars", label: "Total sugars", unit: "g" },
  { key: "protein", label: "Protein", unit: "g" },
  { key: "potassium", label: "Potassium", unit: "mg" },
  { key: "calcium", label: "Calcium", unit: "mg" },
  { key: "iron", label: "Iron", unit: "mg" },
] as const;

type Draft = Record<(typeof FIELDS)[number]["key"], string>;

const EMPTY: Draft = Object.fromEntries(
  FIELDS.map((field) => [field.key, ""]),
) as Draft;

const FROM_TEXT = (from: string) =>
  from === "you"
    ? "your numbers"
    : from === "model"
      ? "the model's, kept"
      : from.startsWith("usda:")
        ? "USDA"
        : from;

function summary(row: NutritionBankRow): string {
  const p = row.per100g;
  return `${p.kcal} kcal · fat ${p.fat} g · carbohydrate ${p.carbs} g · protein ${p.protein} g`;
}

export function NutritionEditor({
  initialRows,
}: {
  initialRows: NutritionBankRow[];
}) {
  const id = useId();
  const [rows, setRows] = useState(initialRows);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>();
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [eachWord, setEachWord] = useState("");
  const [eachGrams, setEachGrams] = useState("");

  const run = async (
    work: () => Promise<NutritionAnswer>,
    said: (answer: NutritionAnswer) => string,
  ) => {
    setBusy(true);
    try {
      const answer = await work();
      if (answer.rows) {
        setRows(answer.rows);
        setStatus(said(answer));
        return true;
      }
      setStatus(answer.message ?? "Nothing changed.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const filled =
    name.trim() !== "" && FIELDS.every((field) => draft[field.key].trim());

  return (
    <div className="flex flex-col gap-4" data-testid="nutrition-bank">
      <form
        className="flex flex-col gap-3"
        aria-label="Add nutrition"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!filled) return;
          const per100g = Object.fromEntries(
            FIELDS.map((field) => [field.key, Number(draft[field.key])]),
          );
          const each =
            eachWord.trim() && eachGrams.trim()
              ? { [eachWord.trim()]: Number(eachGrams) }
              : undefined;
          const done = await run(
            () =>
              setNutritionAction({
                name: name.trim(),
                per100g,
                ...(each ? { each } : {}),
              }),
            (answer) => `Saved ${answer.key}: ${per100g.kcal} kcal per 100 g.`,
          );
          if (done) {
            setName("");
            setDraft(EMPTY);
            setEachWord("");
            setEachGrams("");
          }
        }}
      >
        <label className="flex flex-col gap-1 text-sm" htmlFor={`${id}-name`}>
          Ingredient
          <Input
            id={`${id}-name`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            className="h-9 w-56"
          />
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">In 100 g</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {FIELDS.map((field) => (
              <label
                key={field.key}
                className="flex flex-col gap-1 text-sm"
                htmlFor={`${id}-${field.key}`}
              >
                {field.label} ({field.unit})
                <Input
                  id={`${id}-${field.key}`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={draft[field.key]}
                  onChange={(event) =>
                    setDraft((old) => ({
                      ...old,
                      [field.key]: event.target.value,
                    }))
                  }
                  className="h-9 font-mono tabular-nums"
                />
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="flex flex-wrap items-end gap-2">
          <legend className="mb-1 text-sm font-medium">
            One piece weighs (optional)
          </legend>
          <label
            className="flex flex-col gap-1 text-sm"
            htmlFor={`${id}-each-word`}
          >
            Size or unit
            <Input
              id={`${id}-each-word`}
              value={eachWord}
              placeholder="medium"
              onChange={(event) => setEachWord(event.target.value)}
              maxLength={24}
              className="h-9 w-32"
            />
          </label>
          <label
            className="flex flex-col gap-1 text-sm"
            htmlFor={`${id}-each-grams`}
          >
            Grams
            <Input
              id={`${id}-each-grams`}
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={eachGrams}
              onChange={(event) => setEachGrams(event.target.value)}
              className="h-9 w-28 font-mono tabular-nums"
            />
          </label>
        </fieldset>
        <div>
          <Button type="submit" variant="outline" disabled={busy || !filled}>
            Add
          </Button>
        </div>
      </form>
      <p className="text-sm" role="status" aria-live="polite">
        {status ?? ""}
      </p>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Your nutrition entries</caption>
            <thead>
              <tr className="border-b border-border text-left">
                <th scope="col" className="py-2 pr-3 font-medium">
                  Ingredient
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  In 100 g
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  From
                </th>
                <th scope="col" className="py-2 font-medium">
                  <span className="sr-only">Reset</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.key}
                  className="border-b border-border"
                  data-testid="nutrition-bank-row"
                >
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    <span className="block">{row.key}</span>
                    {row.each ? (
                      <span className="block text-xs text-muted-foreground">
                        {Object.entries(row.each)
                          .map(([word, grams]) => `one ${word} ${grams} g`)
                          .join(", ")}
                      </span>
                    ) : null}
                  </th>
                  <td className="py-2 pr-3 font-mono tabular-nums">
                    {summary(row)}
                  </td>
                  <td className="py-2 pr-3">
                    {row.origin === "changed"
                      ? `Changed (was ${row.builtInKcal} kcal)`
                      : "Yours"}
                    <span className="block text-xs text-muted-foreground">
                      {FROM_TEXT(row.from)}
                    </span>
                  </td>
                  <td className="py-2 text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      aria-label={
                        row.origin === "changed"
                          ? `Reset ${row.key} to the built-in nutrition`
                          : `Remove ${row.key}`
                      }
                      onClick={() =>
                        void run(
                          () => resetNutritionAction(row.key),
                          () =>
                            row.origin === "changed"
                              ? `Reset ${row.key} to the built-in ${row.builtInKcal} kcal per 100 g.`
                              : `Removed ${row.key}.`,
                        )
                      }
                    >
                      {row.origin === "changed" ? "Reset" : "Remove"}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p
          className="text-sm text-muted-foreground"
          data-testid="nutrition-bank-empty"
        >
          None of your own yet: every label reads USDA&apos;s built-in values.
        </p>
      )}
    </div>
  );
}
