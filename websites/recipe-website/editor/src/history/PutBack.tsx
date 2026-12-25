"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Changes } from "recipe-website-common/components/Form/ChangedSinceOpened";
import { putBackVersion } from "recipe-editor/controller/actions/recipeHistory";
import type { RecipeVersion } from "recipe-editor/controller/recipeHistory";

function Photo({ src, label }: { src?: string; label: string }) {
  return (
    <figure className="flex w-40 flex-col gap-1">
      {src ? (
        /* The stored file itself: an old one has no resized copies. */
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={label}
          className="aspect-[4/3] w-full rounded-md object-cover"
        />
      ) : (
        <div className="flex aspect-[4/3] items-center justify-center rounded-md bg-muted text-sm">
          No photo
        </div>
      )}
      <figcaption className="text-xs">{label}</figcaption>
    </figure>
  );
}

/**
 * An earlier version against the recipe as it is now: each part that
 * differs, ticked, and one button that puts the ticked ones back.
 */
export function PutBack({
  slug,
  version,
}: {
  slug: string;
  version: RecipeVersion;
}) {
  const router = useRouter();
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<{ text: string; again?: true }>();
  const [pending, startTransition] = useTransition();
  const { parts, photos, commit, base } = version;
  const picked = parts.filter(
    (part) => !part.unavailable && !left.has(part.key),
  );

  const putBack = () =>
    startTransition(async () => {
      setProblem(undefined);
      let outcome;
      try {
        outcome = await putBackVersion({
          slug,
          commit,
          base,
          parts: picked.map(({ key }) => key),
        });
      } catch {
        setProblem({
          text: "The editor didn't answer. Look at the recipe's versions before you try again.",
        });
        return;
      }
      if ("ok" in outcome) {
        router.push(`/recipe/${slug}/history?done=1`);
      } else if ("changed" in outcome) {
        setProblem({
          text: "This recipe was changed since you opened this page, so nothing was put back.",
          again: true,
        });
      } else setProblem({ text: outcome.error });
    });

  if (parts.length === 0) {
    return <p>The recipe already says what this version did.</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-3">
        {parts.map((part) => (
          <li
            key={part.key}
            className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3"
            data-testid={`put-back-${part.key}`}
          >
            <label className="flex min-h-10 items-center gap-3 font-semibold">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={!part.unavailable && !left.has(part.key)}
                disabled={Boolean(part.unavailable) || pending}
                onChange={(event) => {
                  const next = new Set(left);
                  if (event.target.checked) next.delete(part.key);
                  else next.add(part.key);
                  setLeft(next);
                }}
              />
              {part.label}
            </label>
            {part.unavailable ? (
              <p className="text-sm">{part.unavailable}</p>
            ) : null}
            {part.key === "image" && photos ? (
              <div className="flex flex-wrap gap-3">
                <Photo
                  label="Now"
                  src={
                    photos.now &&
                    `/uploads/recipe/${slug}/uploads/${encodeURIComponent(photos.now)}`
                  }
                />
                {part.unavailable ? null : (
                  <Photo
                    label="Then"
                    src={
                      photos.then
                        ? `/recipe/${slug}/history/photo/${commit}`
                        : undefined
                    }
                  />
                )}
              </div>
            ) : (
              <Changes before={part.before} after={part.after} />
            )}
          </li>
        ))}
      </ul>
      <p className="text-sm">
        This saves the recipe again. The version you have now stays in the list,
        so you can go back to it too.
      </p>
      {problem ? (
        <div
          role="alert"
          className="flex flex-col items-start gap-2 border-l-2 border-destructive pl-3 text-sm"
        >
          <p>{problem.text}</p>
          {problem.again ? (
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              onClick={() => {
                setProblem(undefined);
                router.refresh();
              }}
            >
              Compare again
            </Button>
          ) : null}
        </div>
      ) : null}
      <Button
        type="button"
        className="min-h-11 self-start"
        disabled={pending || picked.length === 0}
        onClick={putBack}
      >
        {pending
          ? "Putting it back…"
          : picked.length === parts.length || picked.length === 0
            ? "Put it back"
            : `Put back ${picked.length} of ${parts.length} parts`}
      </Button>
    </div>
  );
}
