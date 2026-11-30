"use client";

import { useState, useTransition } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { saveCuratorAdvancedAction } from "./curatorAdvancedActions";

/**
 * Settings → Tools → Advanced (54a, Roger on 53b's b08): "Rename taken slugs
 * automatically", off by default. Off, a curator import whose slug another
 * recipe holds waits under its own slug, and its card offers "Import as
 * <slug>-<site>"; on, it is held and saved at `<slug>-<site>` without
 * asking. Nothing is saved until Save.
 */
export function CuratorAdvanced({ initial = false }: { initial?: boolean }) {
  const [rename, setRename] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [message, setMessage] = useState<{ text: string; ok: boolean }>();
  const [pending, startTransition] = useTransition();
  const save = () =>
    startTransition(async () => {
      const result = await saveCuratorAdvancedAction(rename);
      setMessage({ text: result.message, ok: result.ok });
      if (result.ok && result.renameTakenSlugs !== undefined) {
        setRename(result.renameTakenSlugs);
        setSaved(result.renameTakenSlugs);
      }
    });
  return (
    <div className="space-y-3" data-testid="curator-advanced">
      <div className="flex items-start gap-2">
        <Checkbox
          id="curator-rename-taken-slugs"
          className="mt-0.5"
          checked={rename}
          onCheckedChange={(value) => setRename(value === true)}
          aria-describedby="curator-rename-taken-slugs-hint"
        />
        <div className="flex flex-col gap-0.5">
          <label htmlFor="curator-rename-taken-slugs" className="text-sm">
            Rename taken slugs automatically (&lt;slug&gt;-&lt;site&gt;)
          </label>
          <p
            id="curator-rename-taken-slugs-hint"
            className="text-xs text-muted-foreground"
          >
            When a recipe the curator would import has the same slug as one of
            yours, or as another pick of the same run, it is held, and saved, at
            that slug with its site&apos;s name on, without asking. Off: it
            waits under its own slug, and its card offers “Import as
            &lt;slug&gt;-&lt;site&gt;”. Linked recipes an import brings in
            always take the site&apos;s name.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          onClick={save}
          disabled={pending || rename === saved}
        >
          Save
        </Button>
        <p
          role="status"
          data-testid="curator-advanced-status"
          className={`text-sm ${message && !message.ok ? "text-destructive" : "text-success"}`}
        >
          {message?.text}
        </p>
      </div>
    </div>
  );
}
