"use client";

import { useState, useTransition } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { PublicAiModels } from "recipe-editor/controller/llm/aiModels";
import type { ModelChoice } from "recipe-editor/controller/llm/modelChoice";
import { AiModelChoice, taskAutoWords, usableChoice } from "@/ai/AiModelChoice";
import {
  saveImportModelAction,
  saveTaskModelAction,
} from "./importModelActions";

/** 61b: the two defaults' words, actions and test ids. */
const KINDS = {
  import: {
    legend: "Imports read with",
    hint: "Every kind of import: a page, pasted text, a video, photos. A curator run on Claude imports on Claude whatever this says.",
    save: saveImportModelAction,
    testId: "import-model",
  },
  task: {
    legend: "Other AI tasks use",
    hint: "Fill gaps, step uses, Edit with AI, grams, Add nutrition, look for alternatives, the shopping list's Tidy and asks, and Ask. Edit with AI and Tidy can still pick per run; Auto remembers that pick.",
    save: saveTaskModelAction,
    testId: "task-model",
  },
} as const;

/**
 * Settings › Tools › "AI model for imports" (61a): Auto, Local or Claude —
 * what an import reads with when it doesn't say (the form's "Read with"
 * starts here; the CLI's `--model` and MCP's `model` override it). A model
 * this editor has no setup for is shown disabled, with why. Nothing is
 * saved until Save.
 */
export function ImportModelSetting({
  models,
  initial,
  kind = "import",
  lastPick,
}: {
  models: PublicAiModels;
  initial: ModelChoice;
  /** 61b: imports' default, or the other AI tasks' ("AI model for other tasks"). */
  kind?: keyof typeof KINDS;
  /** 65d: the other tasks' last explicit pick, which their Auto reads with first. */
  lastPick?: "local" | "claude";
}) {
  const words = KINDS[kind];
  const [choice, setChoice] = useState<ModelChoice>(() =>
    usableChoice(initial, models),
  );
  const [saved, setSaved] = useState<ModelChoice>(initial);
  const [message, setMessage] = useState<{ text: string; ok: boolean }>();
  const [pending, startTransition] = useTransition();
  const save = () =>
    startTransition(async () => {
      const result = await words.save(choice);
      setMessage({ text: result.message, ok: result.ok });
      if (result.ok && result.choice) {
        setChoice(result.choice);
        setSaved(result.choice);
      }
    });
  return (
    <div className="space-y-3" data-testid={`${words.testId}-setting`}>
      <AiModelChoice
        models={models}
        value={choice}
        onChange={setChoice}
        legend={words.legend}
        testId={`${words.testId}-default`}
        hint={words.hint}
        {...(kind === "task"
          ? { autoText: taskAutoWords(models, lastPick) }
          : {})}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          onClick={save}
          disabled={pending || choice === saved}
        >
          Save
        </Button>
        <p
          role="status"
          data-testid={`${words.testId}-status`}
          className={`text-sm ${message && !message.ok ? "text-destructive" : "text-success"}`}
        >
          {message?.text}
        </p>
      </div>
    </div>
  );
}
