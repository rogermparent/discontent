"use client";

/**
 * "Plain names mean" (59a, Roger's a01: "make sure it's configurable"):
 * what a recipe line that names only "butter", "milk" or "ground beef"
 * counts as on the Nutrition panel — a select a plain name, the built-in
 * kind marked. A line that names its kind ("unsalted butter", "2% milk")
 * is that kind whatever is chosen here. Each change is checked on the
 * server (`setNutritionDefault`) and is one commit to
 * `conversions/nutrition.json`; choosing the built-in kind takes the choice
 * out of the file.
 *
 * Radix Select (40c): a spec waits for hydration before opening one.
 */
import { useId, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@discontent/component-library/components/ui/select";
import type { NutritionDefaultRow } from "recipe-editor/controller/curation/conversions";
import { setNutritionDefaultAction } from "./conversionsActions";
import { KindWeightsEditor } from "./KindWeightsEditor";

export function PlainNamesEditor({
  initialRows,
}: {
  initialRows: NutritionDefaultRow[];
}) {
  const id = useId();
  const [rows, setRows] = useState(initialRows);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string>();

  const choose = async (row: NutritionDefaultRow, option: string) => {
    if (option === row.chosen) return;
    const label =
      row.options.find((each) => each.id === option)?.label ?? option;
    setBusy(true);
    try {
      const answer = await setNutritionDefaultAction(row.name, option);
      if (answer.rows) {
        setRows(answer.rows);
        setStatus(
          `Plain “${row.name}” now counts as ${label.toLowerCase()}${option === row.builtIn ? " (built in)" : ""}.`,
        );
      } else {
        setStatus(answer.message ?? "Nothing changed.");
      }
    } catch (error) {
      setStatus(
        `Couldn\u2019t save: ${error instanceof Error ? error.message : "the change did not go through"}.`,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-3"
      data-testid="plain-names"
    >
      <div className="flex flex-col gap-1">
        <h3 id={`${id}-title`} className="text-base font-semibold">
          Plain names mean
        </h3>
        <p className="text-sm text-muted-foreground">
          What a line counts as when it names only the food. A line that says
          its kind (&ldquo;unsalted butter&rdquo;, &ldquo;2% milk&rdquo;,
          &ldquo;85/15 ground beef&rdquo;) is that kind whatever you choose
          here. A kind weighs what the plain name does unless you give it its
          own weights under Weights.
        </p>
      </div>
      <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {rows.map((row) => {
          const labelId = `${id}-${row.name.replace(/\W+/g, "-")}`;
          const chosen = row.options.find((option) => option.id === row.chosen);
          return (
            <li
              key={row.name}
              className="flex flex-col gap-1"
              data-testid="plain-name"
              data-name={row.name}
              data-chosen={row.chosen}
            >
              <span id={labelId} className="text-sm font-medium">
                {row.label}
              </span>
              <Select
                value={row.chosen}
                disabled={busy}
                onValueChange={(value) => void choose(row, value)}
              >
                <SelectTrigger
                  size="sm"
                  aria-labelledby={labelId}
                  className="w-full sm:w-64"
                  data-testid="plain-name-select"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {row.options.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.label}
                      {option.id === row.builtIn ? " (built in)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {chosen?.source ? (
                <span className="text-xs text-muted-foreground">
                  {chosen.source}
                </span>
              ) : null}
              {/* 60c: a kind's own piece and cup weights, closed by default. */}
              <KindWeightsEditor
                row={row}
                busy={busy}
                setBusy={setBusy}
                onAnswer={(answer, text) => {
                  if (answer.rows) setRows(answer.rows);
                  setStatus(text);
                }}
              />
            </li>
          );
        })}
      </ul>
      <p className="text-sm" role="status" aria-live="polite">
        {status ?? ""}
      </p>
    </section>
  );
}
