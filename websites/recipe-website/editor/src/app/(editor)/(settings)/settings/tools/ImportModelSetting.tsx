"use client";

import { useState, useTransition } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { PublicAiModels } from "recipe-editor/controller/llm/aiModels";
import type { ModelChoice } from "recipe-editor/controller/llm/modelChoice";
import { AiModelChoice, usableChoice } from "@/ai/AiModelChoice";
import { saveImportModelAction } from "./importModelActions";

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
}: {
  models: PublicAiModels;
  initial: ModelChoice;
}) {
  const [choice, setChoice] = useState<ModelChoice>(() =>
    usableChoice(initial, models),
  );
  const [saved, setSaved] = useState<ModelChoice>(initial);
  const [message, setMessage] = useState<{ text: string; ok: boolean }>();
  const [pending, startTransition] = useTransition();
  const save = () =>
    startTransition(async () => {
      const result = await saveImportModelAction(choice);
      setMessage({ text: result.message, ok: result.ok });
      if (result.ok && result.choice) {
        setChoice(result.choice);
        setSaved(result.choice);
      }
    });
  return (
    <div className="space-y-3" data-testid="import-model-setting">
      <AiModelChoice
        models={models}
        value={choice}
        onChange={setChoice}
        legend="Imports read with"
        testId="import-model-default"
        hint="Every kind of import: a page, pasted text, a video, photos. A curator run on Claude imports on Claude whatever this says."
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
          data-testid="import-model-status"
          className={`text-sm ${message && !message.ok ? "text-destructive" : "text-success"}`}
        >
          {message?.text}
        </p>
      </div>
    </div>
  );
}
