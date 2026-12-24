"use client";

import { useEffect, useEffectEvent, useId, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@discontent/component-library/components/ui/dialog";
import { refreshContent } from "../../context/contentFreshness";
import { useTagLabel } from "../../context/TagLabelsContext";
import {
  changeCount,
  changeKey,
  pickedChanges,
  previewSummary,
  savedSummary,
  startingTicks,
  type RereadChange,
  type RereadPreview,
  type RereadSaved,
  type RereadTags,
} from "../../util/rereadTags";

const UNREACHED =
  "Couldn’t reach the editor. Check the connection and try again.";

/**
 * "Re-read tags" (71d): what one recipe, or a selection of them, reads as
 * now against the tags it carries. Tags to add start ticked, tags to take
 * off don't, and nothing is written before Save, which makes one commit.
 *
 * Mount it to read (`slugs` is what it reads, once); the editor passes the
 * two server actions, and the export never renders it.
 */
export function RereadTagsDialog({
  slugs,
  reread,
  onClose,
}: {
  slugs: string[];
  reread: RereadTags;
  onClose: () => void;
}) {
  const [preview, setPreview] = useState<RereadPreview>();
  const [ticks, setTicks] = useState<ReadonlySet<string>>(new Set());
  const [saved, setSaved] = useState<RereadSaved>();
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  /* Reads on opening, and again on Try again (`attempt`). */
  const [attempt, setAttempt] = useState(0);
  const ask = useEffectEvent(() => reread.preview(slugs));
  useEffect(() => {
    let open = true;
    ask().then(
      (answer) => {
        if (!open) return;
        if ("error" in answer) {
          setError(answer.error);
          return;
        }
        setTicks(startingTicks(answer.recipes));
        setPreview(answer);
      },
      () => {
        if (open) setError(UNREACHED);
      },
    );
    return () => {
      open = false;
    };
  }, [attempt]);

  const picks = pickedChanges(preview?.recipes ?? [], ticks);
  const count = changeCount(picks);

  const save = async () => {
    setSaving(true);
    setError(undefined);
    try {
      const answer = await reread.save(picks);
      if ("error" in answer) {
        setError(answer.error);
        return;
      }
      setSaved(answer);
      void refreshContent();
    } catch {
      setError(UNREACHED);
    } finally {
      setSaving(false);
    }
  };

  const toggle = (key: string) =>
    setTicks((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const rows = saved ? [] : (preview?.recipes ?? []);
  const status = saved
    ? savedSummary(saved)
    : preview
      ? previewSummary(preview)
      : error
        ? ""
        : "Reading…";

  return (
    <DialogRoot open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="reread-tags-dialog" className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Re-read tags</DialogTitle>
          <DialogDescription>
            Checks vegetarian, quick and main ingredient tags against the name,
            ingredients and times. Other tags stay as they are.
          </DialogDescription>
        </DialogHeader>
        {/* Always mounted, so what a read or a save answers is announced. */}
        <p
          role="status"
          data-testid="reread-tags-status"
          className={status ? "text-sm" : "sr-only"}
        >
          {status}
        </p>
        {rows.length > 0 && (
          <ul className="m-0 flex max-h-[min(26rem,50vh)] list-none flex-col gap-4 overflow-y-auto p-0">
            {rows.map((row) => (
              <li key={row.slug} data-testid="reread-tags-recipe">
                {slugs.length > 1 && (
                  <p className="font-display text-base font-semibold">
                    {row.name}
                  </p>
                )}
                {row.add.map((change) => {
                  const key = changeKey(row.slug, "add", change.tag);
                  return (
                    <ChangeRow
                      key={key}
                      verb="Add"
                      change={change}
                      checked={ticks.has(key)}
                      disabled={saving}
                      onToggle={() => toggle(key)}
                    />
                  );
                })}
                {row.doubts.map((change) => {
                  const key = changeKey(row.slug, "remove", change.tag);
                  return (
                    <ChangeRow
                      key={key}
                      verb="Take off"
                      change={change}
                      checked={ticks.has(key)}
                      disabled={saving}
                      onToggle={() => toggle(key)}
                    />
                  );
                })}
              </li>
            ))}
          </ul>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={onClose}
          >
            {rows.length > 0 ? "Cancel" : "Close"}
          </Button>
          {error && !preview && (
            <Button
              type="button"
              className="min-h-11"
              onClick={() => {
                setError(undefined);
                setAttempt((count) => count + 1);
              }}
            >
              Try again
            </Button>
          )}
          {rows.length > 0 && (
            <Button
              type="button"
              className="min-h-11"
              disabled={saving || count === 0}
              onClick={() => void save()}
              data-testid="reread-tags-save"
            >
              {saving
                ? "Saving…"
                : `Save ${count} ${count === 1 ? "change" : "changes"}`}
            </Button>
          )}
        </div>
      </DialogContent>
    </DialogRoot>
  );
}

/** "its time is 25 min" as a line of its own. */
function sentence(why: string): string {
  return `${why.charAt(0).toUpperCase()}${why.slice(1)}.`;
}

/** One change: its checkbox, "Add Vegetarian", and why under it. */
function ChangeRow({
  verb,
  change,
  checked,
  disabled,
  onToggle,
}: {
  verb: "Add" | "Take off";
  change: RereadChange;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const label = useTagLabel();
  const id = useId();
  const whyId = useId();
  return (
    <div className="flex min-h-11 items-start gap-3 py-2">
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onToggle}
        aria-describedby={whyId}
        className="mt-0.5 size-6"
      />
      <div className="min-w-0 text-sm">
        <label htmlFor={id} className="cursor-pointer font-medium">
          {verb} {label(change.tag)}
        </label>
        <p id={whyId} className="text-muted-foreground">
          {sentence(change.why)}
        </p>
      </div>
    </div>
  );
}
