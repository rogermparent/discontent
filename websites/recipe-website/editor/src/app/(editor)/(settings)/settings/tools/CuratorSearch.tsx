"use client";

import { useState, useTransition } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { saveCuratorSearchAction } from "./curatorSearchActions";

/**
 * Settings → Tools → Advanced (63g; Roger, 2026-12-09: "Use Claude where
 * possible for recipe AI curation/searching"): "Search with Claude on
 * Claude runs", on by default. On, a curator plan that runs on the Claude
 * API searches through Anthropic's web search, counted in the run's cost,
 * with SearXNG as the fallback; off, every plan searches through SearXNG.
 * Nothing is saved until Save.
 */
export function CuratorSearch({ initial = true }: { initial?: boolean }) {
  const [claude, setClaude] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [message, setMessage] = useState<{ text: string; ok: boolean }>();
  const [pending, startTransition] = useTransition();
  const save = () =>
    startTransition(async () => {
      const result = await saveCuratorSearchAction(claude);
      setMessage({ text: result.message, ok: result.ok });
      if (result.ok && result.claudeSearch !== undefined) {
        setClaude(result.claudeSearch);
        setSaved(result.claudeSearch);
      }
    });
  return (
    <div className="space-y-3" data-testid="curator-search">
      <div className="flex items-start gap-2">
        <Checkbox
          id="curator-claude-search"
          className="mt-0.5"
          checked={claude}
          onCheckedChange={(value) => setClaude(value === true)}
          aria-describedby="curator-claude-search-hint"
        />
        <div className="flex flex-col gap-0.5">
          <label htmlFor="curator-claude-search" className="text-sm">
            Search with Claude on Claude runs
          </label>
          <p
            id="curator-claude-search-hint"
            className="text-xs text-muted-foreground"
          >
            When a curator run is on the Claude API — picked, or Auto&apos;s
            choice while the GPU is busy — its searches go through Claude&apos;s
            web search: about a cent each, counted in the run&apos;s cost and
            its budget. If Claude&apos;s search fails, the run searches through
            SearXNG and says so. Off: every run searches through SearXNG.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          onClick={save}
          disabled={pending || claude === saved}
        >
          Save
        </Button>
        <p
          role="status"
          data-testid="curator-search-status"
          className={`text-sm ${message && !message.ok ? "text-destructive" : "text-success"}`}
        >
          {message?.text}
        </p>
      </div>
    </div>
  );
}
