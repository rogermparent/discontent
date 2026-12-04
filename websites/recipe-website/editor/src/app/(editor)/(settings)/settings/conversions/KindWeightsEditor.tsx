"use client";

/**
 * A plain name's kinds' own weights (60c, Roger's a03: "we should probably
 * allow for overriding weights with variants"): under each select of
 * Plain names mean, a closed "Weights" disclosure listing its kinds, each
 * with what one piece weighs by word (a size, for eggs) and what a cup
 * weighs, in grams. The placeholders are today's weights (the plain
 * name's, 59a Da2); a filled field is yours, used whenever that kind is
 * counted — chosen above, or named on the line. Save replaces the kind's
 * weights with what is filled in; Clear takes them out. Each is checked on
 * the server (`setNutritionKindWeights`) and is one commit; a refusal is
 * said beside the kind.
 */
import { useId, useState } from "react";
import { Button } from "@discontent/component-library/components/Button";
import { Input } from "@discontent/component-library/components/ui/input";
import type {
  NutritionDefaultRow,
  NutritionKindRow,
} from "recipe-editor/controller/curation/conversions";
import {
  setNutritionKindWeightsAction,
  type NutritionDefaultAnswer,
} from "./conversionsActions";

/** Piece words that are a size: "One large bell pepper", not "One large". */
const SIZE_WORDS = new Set([
  "extra large",
  "jumbo",
  "large",
  "medium",
  "small",
  "extra small",
]);

const pieceLabel = (row: NutritionDefaultRow, word: string) =>
  SIZE_WORDS.has(word) ? `One ${word} ${row.name}` : `One ${word}`;

type Draft = Record<string, string>;

/** The cup field's draft key: never a piece word (those are letters and spaces). */
const CUP = "#cup";

function draftOf(kind: NutritionKindRow): Draft {
  const draft: Draft = {};
  for (const piece of kind.pieces) {
    draft[piece.word] = piece.yours === undefined ? "" : String(piece.yours);
  }
  if (kind.cup) {
    draft[CUP] = kind.cup.yours === undefined ? "" : String(kind.cup.yours);
  }
  return draft;
}

const hasYours = (kind: NutritionKindRow) =>
  kind.pieces.some((piece) => piece.yours !== undefined) ||
  kind.cup?.yours !== undefined;

function KindRow({
  row,
  kind,
  busy,
  save,
}: {
  row: NutritionDefaultRow;
  kind: NutritionKindRow;
  busy: boolean;
  save: (
    kind: NutritionKindRow,
    weights: { each?: Record<string, number>; cup?: number },
  ) => Promise<string | undefined>;
}) {
  const id = useId();
  const [draft, setDraft] = useState<Draft>(() => draftOf(kind));
  const [error, setError] = useState<string>();
  const errorId = `${id}-error`;
  const fieldProps = error
    ? { "aria-invalid": true, "aria-describedby": errorId }
    : {};

  const submit = async (clear: boolean) => {
    setError(undefined);
    const each: Record<string, number> = {};
    let cup: number | undefined;
    if (!clear) {
      for (const [word, text] of Object.entries(draft)) {
        if (!text.trim()) continue;
        const grams = Number(text);
        if (!Number.isFinite(grams)) {
          setError(
            `${word === CUP ? "A cup" : pieceLabel(row, word)} isn't a number of grams.`,
          );
          return;
        }
        if (word === CUP) cup = grams;
        else each[word] = grams;
      }
    }
    const refused = await save(kind, {
      ...(Object.keys(each).length ? { each } : {}),
      ...(cup !== undefined ? { cup } : {}),
    });
    if (refused) setError(refused);
  };

  const fields = [
    ...kind.pieces.map((piece) => ({
      key: piece.word,
      slug: piece.word.replace(/\W+/g, "-"),
      label: `${pieceLabel(row, piece.word)} (g)`,
      today: piece.today,
    })),
    ...(kind.cup
      ? [{ key: CUP, slug: "cup", label: "A cup (g)", today: kind.cup.today }]
      : []),
  ];

  return (
    <li data-testid="kind-weight" data-kind={kind.id}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit(false);
        }}
      >
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">
            {kind.label}
            {hasYours(kind) ? (
              <span className="ml-2 rounded-sm bg-muted px-1 text-xs font-normal">
                yours
              </span>
            ) : null}
          </legend>
          <div className="flex flex-wrap items-end gap-2">
            {fields.map((field) => (
              <label
                key={field.key}
                className="flex flex-col gap-1 text-xs"
                htmlFor={`${id}-${field.slug}`}
              >
                {field.label}
                <Input
                  id={`${id}-${field.slug}`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  placeholder={
                    field.today === undefined ? "none" : String(field.today)
                  }
                  value={draft[field.key] ?? ""}
                  disabled={busy}
                  onChange={(event) =>
                    setDraft((old) => ({
                      ...old,
                      [field.key]: event.target.value,
                    }))
                  }
                  className="h-8 w-28 font-mono tabular-nums"
                  {...fieldProps}
                />
              </label>
            ))}
            <Button type="submit" variant="outline" size="sm" disabled={busy}>
              Save
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy || !hasYours(kind)}
              aria-label={`Clear your weights for ${kind.label.toLowerCase()} ${row.name}`}
              onClick={() => void submit(true)}
            >
              Clear
            </Button>
          </div>
          {error ? (
            <p
              id={errorId}
              role="alert"
              className="border-l-2 border-destructive pl-2 text-xs text-foreground"
            >
              {error}
            </p>
          ) : null}
        </fieldset>
      </form>
    </li>
  );
}

export function KindWeightsEditor({
  row,
  busy,
  setBusy,
  onAnswer,
}: {
  row: NutritionDefaultRow;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  /** The rows as they now are, and the status line's words. */
  onAnswer: (answer: NutritionDefaultAnswer, status: string) => void;
}) {
  const save = async (
    kind: NutritionKindRow,
    weights: { each?: Record<string, number>; cup?: number },
  ): Promise<string | undefined> => {
    const what = `${kind.label.toLowerCase()} ${row.name}`;
    setBusy(true);
    try {
      const answer = await setNutritionKindWeightsAction({
        name: row.name,
        option: kind.id,
        ...weights,
      });
      if (!answer.rows) return answer.message ?? "Nothing changed.";
      const cleared = !weights.each && weights.cup === undefined;
      onAnswer(
        answer,
        !answer.changed
          ? `Your weights for ${what} were already so: nothing changed.`
          : cleared
            ? `${what[0].toUpperCase()}${what.slice(1)} weighs as built in again.`
            : `Saved your weights for ${what}.`,
      );
      return undefined;
    } catch (error) {
      return `Couldn’t save: ${error instanceof Error ? error.message : "the change did not go through"}.`;
    } finally {
      setBusy(false);
    }
  };

  const anyYours = row.kinds.some(hasYours);
  return (
    <details className="text-sm" data-testid="kind-weights">
      <summary className="cursor-pointer text-xs text-muted-foreground">
        Weights<span className="sr-only"> for {row.label}</span>
        {anyYours ? " (yours set)" : ""}
      </summary>
      <p className="mt-2 text-xs text-muted-foreground">
        What one of each kind weighs, in grams. Empty is today&apos;s weight
        (shown faintly); yours is used whenever that kind is counted.
      </p>
      <ul className="mt-2 flex flex-col gap-3">
        {row.kinds.map((kind) => (
          <KindRow
            /* Remount on a save, so the fields show what was kept. */
            key={`${kind.id}:${JSON.stringify(draftOf(kind))}`}
            row={row}
            kind={kind}
            busy={busy}
            save={save}
          />
        ))}
      </ul>
    </details>
  );
}
