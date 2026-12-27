"use client";

import { useState, useTransition } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import type {
  CuratorModelOption,
  CuratorSetup,
} from "recipe-editor/controller/agent/curator";
import { ModelChoice } from "@/curator/ModelChoice";
import { saveCuratorModelAction } from "./curatorModelActions";

/**
 * Settings → Tools → "Who answers the curator" (2026-12-26): the model
 * `/curator`'s asks run on, and Claude's newer web tools. `initial` is what
 * is in force now, saved or not. Nothing is saved until Save.
 */
export function CuratorModelSetting({
  setup,
  initial,
}: {
  setup: CuratorSetup;
  initial: { model?: CuratorModelOption["id"]; newerWebTools: boolean };
}) {
  const [model, setModel] = useState(initial.model);
  const [newer, setNewer] = useState(initial.newerWebTools);
  const [saved, setSaved] = useState(initial);
  const [message, setMessage] = useState<{ text: string; ok: boolean }>();
  const [pending, startTransition] = useTransition();
  const option = setup.models?.find(({ id }) => id === model);
  const save = () => {
    if (!model) return;
    startTransition(async () => {
      const result = await saveCuratorModelAction({
        model,
        newerWebTools: newer,
      });
      setMessage({ text: result.message, ok: result.ok });
      if (result.saved) setSaved(result.saved);
    });
  };
  return (
    <div className="space-y-3" data-testid="curator-model-setting">
      <ModelChoice
        setup={setup}
        value={model ?? ""}
        onChange={(id) => {
          setModel(id);
          /* On with a model that has them, as they are by default. */
          setNewer(
            setup.models?.find((each) => each.id === id)?.newerWebTools ??
              false,
          );
        }}
      />
      {option?.newerWebTools && (
        <div
          className="flex items-start gap-2"
          data-testid="curator-newer-web-tools"
        >
          <Checkbox
            id="curator-newer"
            className="mt-0.5"
            checked={newer}
            onCheckedChange={(value) => setNewer(value === true)}
            aria-describedby="curator-newer-hint"
          />
          <div className="flex flex-col gap-0.5">
            <label htmlFor="curator-newer" className="text-sm">
              Use newer web tools
            </label>
            <p
              id="curator-newer-hint"
              className="text-xs text-muted-foreground"
            >
              Claude&apos;s web search with dynamic filtering: fewer tokens on a
              search-heavy ask.
            </p>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          onClick={save}
          disabled={
            pending ||
            !model ||
            (model === saved.model && newer === saved.newerWebTools)
          }
        >
          Save
        </Button>
        <p
          role="status"
          data-testid="curator-model-status"
          className={`text-sm ${message && !message.ok ? "text-destructive" : "text-success"}`}
        >
          {message?.text}
        </p>
      </div>
    </div>
  );
}
