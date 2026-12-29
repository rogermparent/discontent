"use client";

import { useId, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import { useTagLabel } from "recipe-website-common/context/TagLabelsContext";
import { foldTwins } from "recipe-editor/controller/actions/recipeFold";
import type {
  Take,
  TakeKey,
} from "recipe-editor/controller/curation/recipeFoldTakes";
import { useSaying } from "./Said";

/**
 * What the kept recipe takes over, ticked, and the one button that folds.
 * Mounted anew for each pair and each version of it (`key`), so ticks are
 * never carried from one pair to another.
 */
export function FoldForm({
  keep,
  folded,
  takes,
  version,
}: {
  keep: { slug: string; name: string };
  folded: { slug: string; name: string };
  takes: Take[];
  version: string;
}) {
  const { busy, act } = useSaying();
  const [ticked, setTicked] = useState<ReadonlySet<TakeKey>>(
    () => new Set(takes.filter(({ on }) => on).map(({ key }) => key)),
  );
  const toggle = (key: TakeKey) =>
    setTicked((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        act(async () => {
          const answer = await foldTwins({
            keep: keep.slug,
            fold: folded.slug,
            take: [...ticked],
            version,
          });
          if ("error" in answer) return answer;
          return [
            `${folded.name} is folded into ${keep.name}.`,
            ...answer.warnings,
          ].join(" ");
        });
      }}
    >
      {takes.length > 0 && (
        <fieldset className="m-0 flex flex-col border-0 p-0">
          <legend className="font-display text-lg font-semibold">
            Bring over from {folded.name}
          </legend>
          {takes.map((take) => (
            <TakeRow
              key={take.key}
              take={take}
              checked={ticked.has(take.key)}
              disabled={busy}
              onToggle={() => toggle(take.key)}
            />
          ))}
        </fieldset>
      )}
      <div className="flex flex-col items-start gap-2">
        <Button
          type="submit"
          className="h-auto min-h-11 whitespace-normal"
          disabled={busy}
          data-testid="fold-twins"
        >
          Fold into {keep.name}
        </Button>
        <p className="text-sm text-muted-foreground">
          You can undo this here afterwards.
        </p>
      </div>
    </form>
  );
}

function TakeRow({
  take,
  checked,
  disabled,
  onToggle,
}: {
  take: Take;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const label = useTagLabel();
  const id = useId();
  const detailsId = useId();
  const details = [
    ...(take.details ?? []),
    ...(take.tags?.length ? [take.tags.map(label).join(", ")] : []),
  ].filter(Boolean);
  return (
    <div className="flex min-h-11 items-start gap-3 py-2">
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onToggle}
        {...(details.length > 0 ? { "aria-describedby": detailsId } : {})}
        className="mt-0.5 size-6"
      />
      <div className="min-w-0 text-sm">
        <label htmlFor={id} className="cursor-pointer font-medium">
          {take.label}
        </label>
        {details.length > 0 && (
          <div
            id={detailsId}
            className="flex flex-col gap-1 text-muted-foreground [overflow-wrap:anywhere]"
          >
            {details.map((detail) => (
              <p key={detail} className="line-clamp-3">
                {detail}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
