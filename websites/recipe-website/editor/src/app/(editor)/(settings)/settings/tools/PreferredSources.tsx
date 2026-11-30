"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { Input } from "@discontent/component-library/components/ui/input";
import {
  PREFERRED_SOURCES_MAX,
  parsePreferredSources,
} from "recipe-editor/controller/agent/preferredSourcesCheck";
import { savePreferredSourcesAction } from "./preferredSourcesActions";

/**
 * Settings → Tools → Preferred sources (51g, b03): the sites the curator's
 * online plan asks first, in order. Add, remove, move up or down; an empty
 * list is allowed (the open web only). 53b (w02): "Import from these
 * without asking", on by default — the curator imports its picks from
 * these sites itself, marked as its approval. Nothing is saved until Save.
 */
export function PreferredSources({
  initial,
  initialAutoImport = true,
}: {
  initial: string[];
  initialAutoImport?: boolean;
}) {
  const [sites, setSites] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [autoImport, setAutoImport] = useState(initialAutoImport);
  const [savedAutoImport, setSavedAutoImport] = useState(initialAutoImport);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState<{ text: string; ok: boolean }>();
  const [pending, startTransition] = useTransition();

  const root = useRef<HTMLDivElement>(null);
  /** The control to focus once the list has re-rendered (aria-label). */
  const focusLabel = useRef<string>(undefined);
  useEffect(() => {
    const label = focusLabel.current;
    if (!label) return;
    focusLabel.current = undefined;
    const target = [
      ...(root.current?.querySelectorAll<HTMLElement>("[aria-label]") ?? []),
    ].find((element) => element.getAttribute("aria-label") === label);
    target?.focus();
  }, [sites]);

  const switched = autoImport !== savedAutoImport;
  const dirty = sites.join("\n") !== saved.join("\n") || switched;

  const add = () => {
    if (!draft.trim()) return;
    try {
      const next = parsePreferredSources([...sites, draft]);
      if (next.length === sites.length) {
        setMessage({ text: `${draft.trim()} is already listed.`, ok: false });
      } else {
        setSites(next);
        setDraft("");
        setMessage(undefined);
      }
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : "Not a site.",
        ok: false,
      });
    }
  };
  const move = (index: number, by: -1 | 1) => {
    const next = [...sites];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setSites(next);
    /* The button just used may now be disabled: keep focus on the row. */
    const site = sites[index];
    const at = index + by;
    const same = by === -1 ? `Move ${site} up` : `Move ${site} down`;
    const other = by === -1 ? `Move ${site} down` : `Move ${site} up`;
    const stuck = by === -1 ? at === 0 : at === next.length - 1;
    focusLabel.current = stuck ? other : same;
  };
  const save = () =>
    startTransition(async () => {
      const result = await savePreferredSourcesAction(
        sites,
        switched ? autoImport : undefined,
      );
      setMessage({ text: result.message, ok: result.ok });
      if (result.ok && result.sources) {
        setSites(result.sources);
        setSaved(result.sources);
      }
      if (result.ok && result.autoImport !== undefined) {
        setAutoImport(result.autoImport);
        setSavedAutoImport(result.autoImport);
      }
    });

  return (
    <div ref={root} className="space-y-3" data-testid="preferred-sources">
      {sites.length === 0 ? (
        <p
          className="text-sm text-muted-foreground"
          data-testid="preferred-sources-empty"
        >
          No preferred sites: the online plan searches the open web only.
        </p>
      ) : (
        <ol className="divide-y divide-border">
          {sites.map((site, index) => (
            <li
              key={site}
              className="flex flex-wrap items-center gap-2 py-2"
              data-testid="preferred-source"
            >
              <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
                {site}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={index === 0}
                aria-label={`Move ${site} up`}
                onClick={() => move(index, -1)}
              >
                <ArrowUp className="size-4" aria-hidden />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={index === sites.length - 1}
                aria-label={`Move ${site} down`}
                onClick={() => move(index, 1)}
              >
                <ArrowDown className="size-4" aria-hidden />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={`Remove ${site}`}
                onClick={() => {
                  const rest = sites.filter((_, i) => i !== index);
                  setSites(rest);
                  const neighbour = rest[index] ?? rest[index - 1];
                  focusLabel.current = neighbour
                    ? `Remove ${neighbour}`
                    : "Add a site";
                }}
              >
                <X className="size-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ol>
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <Input
          aria-label="Add a site"
          placeholder="example.com"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="max-w-xs"
          disabled={sites.length >= PREFERRED_SOURCES_MAX}
        />
        <Button
          type="submit"
          variant="outline"
          size="sm"
          disabled={sites.length >= PREFERRED_SOURCES_MAX}
        >
          Add
        </Button>
      </form>
      <div
        className="flex items-start gap-2"
        data-testid="preferred-sources-auto-import"
      >
        <Checkbox
          id="preferred-sources-auto-import"
          className="mt-0.5"
          checked={autoImport}
          onCheckedChange={(value) => setAutoImport(value === true)}
          aria-describedby="preferred-sources-auto-import-hint"
        />
        <div className="flex flex-col gap-0.5">
          <label htmlFor="preferred-sources-auto-import" className="text-sm">
            Import from these without asking
          </label>
          <p
            id="preferred-sources-auto-import-hint"
            className="text-xs text-muted-foreground"
          >
            When the curator finds new recipes online, a page from one of these
            sites that you don&apos;t already have and that it picked is
            imported at the end of the run, marked “approved by the curator”
            (Undo in Git). Off: every import waits for you.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={save} disabled={pending || !dirty}>
          Save
        </Button>
        <p
          role="status"
          data-testid="preferred-sources-status"
          className={`text-sm ${message && !message.ok ? "text-destructive" : "text-success"}`}
        >
          {message?.text}
        </p>
      </div>
    </div>
  );
}
