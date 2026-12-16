"use client";

import { Cloud, Cpu, Gauge } from "lucide-react";
import { useId, type ReactNode } from "react";
import { cn } from "@discontent/component-library/lib/utils";
import type { PublicAiModels } from "recipe-editor/controller/llm/aiModels";
import {
  MODEL_CHOICES,
  MODEL_CHOICE_WORDS,
  type ModelChoice,
} from "recipe-editor/controller/llm/modelChoice";

/** Why Local is off for photos (61a review): it has no vision model here. */
export const NO_LOCAL_VISION_WHY =
  "no local vision model here to read photos (RECIPE_LLM_VISION_MODEL in editor/.env)";

/**
 * The registry's entry for `choice` (none for Auto) — for a photo import
 * (`vision` given), Local is off when no local vision model is set up, as
 * `modelFor` would refuse it (`usage`).
 */
export function choiceEntry(
  choice: ModelChoice,
  models: PublicAiModels,
  vision?: boolean,
): PublicAiModels["local"] | undefined {
  if (choice === "claude") return models.claude;
  if (choice === "auto") return undefined;
  return vision === false && models.local.available
    ? { ...models.local, available: false, why: NO_LOCAL_VISION_WHY }
    : models.local;
}

/** Whether `choice` can be picked here: Auto always, the others when set up. */
export function choiceAvailable(
  choice: ModelChoice,
  models: PublicAiModels,
  vision?: boolean,
): boolean {
  return choiceEntry(choice, models, vision)?.available ?? true;
}

/** A choice that can be picked: `choice`, or Auto when it can't. */
export function usableChoice(
  choice: ModelChoice | undefined,
  models: PublicAiModels,
  vision?: boolean,
): ModelChoice {
  return choice && choiceAvailable(choice, models, vision) ? choice : "auto";
}

/**
 * What Auto does here, in a line (61a): the local model while the GPU is
 * free and Claude when it is busy — or, where one of them is missing, what
 * it falls to.
 */
export function autoWords(models: PublicAiModels, vision?: boolean): string {
  if (models.claudeOnly) return "Claude — this editor has no local model";
  if (vision === false && models.local.available) {
    return models.claude.available
      ? "Claude — no local vision model here to read photos"
      : "no model here reads photos";
  }
  if (!models.local.available) {
    return models.claude.available
      ? "Claude — no local model here"
      : "no model is set up here";
  }
  return models.claude.available
    ? "the local model while the GPU is free, Claude when it's busy"
    : "the local model (no Claude key here to send it to when the GPU is busy)";
}

/**
 * What Auto does for the other AI tasks (65d, Roger on 61's b02): the model
 * picked last — Local or Claude — else Claude, and the other when that one
 * can't. `pick` is the last pick when the page knows it; where only one
 * model is set up, `autoWords`' line.
 */
export function taskAutoWords(
  models: PublicAiModels,
  pick?: "local" | "claude",
): string {
  if (
    models.claudeOnly ||
    !models.local.available ||
    !models.claude.available
  ) {
    return autoWords(models);
  }
  if (pick === "local") {
    return "your last pick, the local model — Claude when the GPU is busy";
  }
  if (pick === "claude") {
    return "your last pick, Claude — the local model when Claude can't";
  }
  return "the model you picked last, Local or Claude — Claude until you pick one";
}

/** The model a choice reads with, by name, for the form's hints. */
export function readerName(
  choice: ModelChoice,
  models: PublicAiModels,
  vision?: boolean,
): string | undefined {
  if (choice === "claude") return models.claude.model;
  if (choice === "local") return models.local.model;
  /* Auto on photos with no local vision model: Claude reads them. */
  if (vision === false && models.local.available) return models.claude.model;
  return models.local.model ?? models.claude.model;
}

const ICONS: Record<ModelChoice, typeof Cpu> = {
  auto: Gauge,
  local: Cpu,
  claude: Cloud,
};

/**
 * Auto / Local / Claude (61a): which model reads an import — the form's
 * control beside "Re-read with AI", and Settings › Tools' default. Native
 * radios (one `name`, so a form posts the choice), a model that is not set
 * up here shown disabled with why, and what Auto does said under them.
 * A photo import passes `vision`: without a local vision model, Local is
 * off too, and a Local choice reads as Auto (61a review).
 */
export function AiModelChoice({
  models,
  value,
  onChange,
  name,
  legend,
  hint,
  vision,
  disabled = false,
  testId = "ai-model-choice",
  autoText,
}: {
  models: PublicAiModels;
  value: ModelChoice;
  onChange: (choice: ModelChoice) => void;
  /** The field's name in a form (the import form's `model`). */
  name?: string;
  legend: string;
  /** More under the options: how it reads with the form's other boxes. */
  hint?: ReactNode;
  /**
   * A photo import (61a review): whether a local vision model is set up
   * here. `false` turns Local off, saying why. Absent: not a photo import.
   */
  vision?: boolean;
  /** 61b: the whole choice is off for now (Tidy while a run is going). */
  disabled?: boolean;
  testId?: string;
  /** 65d: what Auto does here, when not imports' rule (the other AI tasks: `taskAutoWords`). */
  autoText?: string;
}) {
  const id = useId();
  const groupName = name ?? `${id}-model`;
  const notes = MODEL_CHOICES.filter(
    (choice) => !choiceAvailable(choice, models, vision),
  );
  /* A choice that is off here reads (and posts) as Auto. */
  const shown = usableChoice(value, models, vision);
  return (
    <fieldset
      className="my-1 flex flex-col gap-1 text-sm"
      data-testid={testId}
      disabled={disabled}
      aria-describedby={`${id}-auto${hint ? ` ${id}-hint` : ""}`}
    >
      <legend className="mb-1 font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {MODEL_CHOICES.map((choice) => {
          const entry = choiceEntry(choice, models, vision);
          const available = entry?.available ?? true;
          const checked = shown === choice;
          const Icon = ICONS[choice];
          return (
            <label
              key={choice}
              data-choice={choice}
              className={cn(
                "flex min-h-11 items-center gap-2 rounded-md border px-3 py-1.5",
                available
                  ? "cursor-pointer bg-background"
                  : "cursor-not-allowed border-dashed bg-muted/40 text-muted-foreground",
                checked && available
                  ? "border-primary ring-1 ring-primary"
                  : available
                    ? "border-input hover:border-foreground/40"
                    : "border-input",
              )}
            >
              <input
                type="radio"
                name={groupName}
                value={choice}
                checked={checked && available}
                disabled={!available}
                onChange={() => {
                  /* A disabled radio never changes the choice, even when a
                   * click reaches it (jsdom, an assistive tool). */
                  if (available && !disabled) onChange(choice);
                }}
                aria-describedby={available ? undefined : `${id}-${choice}-why`}
                className="size-4 shrink-0 accent-primary"
              />
              <Icon aria-hidden className="size-3.5 shrink-0" />
              <span className="font-medium">{MODEL_CHOICE_WORDS[choice]}</span>
              {entry?.model ? (
                <span className="font-mono text-xs text-muted-foreground">
                  {entry.model}
                </span>
              ) : null}
            </label>
          );
        })}
      </div>
      <p id={`${id}-auto`} className="text-muted-foreground">
        Auto: {autoText ?? autoWords(models, vision)}.
      </p>
      {notes.map((choice) => {
        const entry = choiceEntry(choice, models, vision);
        return (
          <p
            key={choice}
            id={`${id}-${choice}-why`}
            className="text-xs text-muted-foreground"
            data-testid={`${testId}-why-${choice}`}
          >
            {MODEL_CHOICE_WORDS[choice]} is off: {entry?.why}.
          </p>
        );
      })}
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </fieldset>
  );
}
