"use client";

import { useId } from "react";
import type { PublicAiModels } from "recipe-editor/controller/llm/aiModels";
import {
  MODEL_CHOICE_WORDS,
  isModelChoice,
} from "recipe-editor/controller/llm/modelChoice";
import { AiModelChoice, taskAutoWords, usableChoice } from "./AiModelChoice";

/**
 * 61b: "Tidy with the model"'s model — Auto, Local or Claude on the shared
 * registry (`AiModelChoice`), in place of 50b's list of models. Where Tidy
 * offers more than one local model (`RECIPE_LLM_TIDY_MODELS`), Local has a
 * "Local model" select beside it: the value is then that model's name, as
 * 50b's ids were, so a run and a card's ask still name it.
 */
export function TidyModelChoice({
  registry,
  locals,
  value,
  onChange,
  disabled,
}: {
  /** The registry with Tidy's own local model (`modelsForTask("tidy")`). */
  registry: PublicAiModels;
  /** Tidy's local models by name, its default first. */
  locals: string[];
  /** `auto`, `local`, `claude`, or one of `locals`. */
  value: string;
  onChange(id: string): void;
  disabled: boolean;
}) {
  const selectId = useId();
  const choice = usableChoice(isModelChoice(value) ? value : "local", registry);
  const named = isModelChoice(value) ? undefined : value;
  return (
    <div className="flex flex-col gap-1" data-testid="shopping-tidy-models">
      <AiModelChoice
        models={registry}
        value={choice}
        onChange={(next) => onChange(next)}
        legend="Model"
        testId="shopping-tidy-model-choice"
        disabled={disabled}
        autoText={taskAutoWords(registry)}
      />
      {locals.length > 1 && choice === "local" ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor={selectId} className="font-medium">
            {MODEL_CHOICE_WORDS.local} model
          </label>
          <select
            id={selectId}
            className="min-h-10 rounded-md border border-input bg-background px-2 text-sm"
            value={named ?? locals[0]}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
            data-testid="shopping-tidy-local-model"
          >
            {locals.map((model) => (
              <option key={model} value={model}>
                {model}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A tidy choice's words, for "Tidying with …" and "Ask … again" (`modelWords`):
 * Auto says the model it reads with while the GPU is free — the run's
 * result and its `model.choose` step say who did.
 */
export function tidyChoiceWords(id: string, registry: PublicAiModels): string {
  if (id === "claude") return registry.claude.model ?? "Claude";
  if (id === "local") return registry.local.model ?? "the local model";
  if (id === "auto") {
    return registry.local.model ?? registry.claude.model ?? "the model";
  }
  return id;
}
