"use client";

import { PutBackPanel } from "@discontent/component-library/components/History/PutBackPanel";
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

/** An earlier version of a recipe, its parts to put back. */
export function PutBack({
  slug,
  version: { parts, photos, commit, base },
}: {
  slug: string;
  version: RecipeVersion;
}) {
  return (
    <PutBackPanel
      noun="recipe"
      parts={parts}
      putBack={(picked) =>
        putBackVersion({ slug, commit, base, parts: picked })
      }
      doneHref={`/recipe/${slug}/history?done=1`}
      renderPart={(part) =>
        part.key === "image" && photos ? (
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
        ) : undefined
      }
    />
  );
}
