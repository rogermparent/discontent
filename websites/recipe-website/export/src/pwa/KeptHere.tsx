"use client";

import { useEffect, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { LibraryAbout } from "recipe-website-common/library/library";
import { BOOK_ASK_MS } from "./KeepRecipes";
import { keptFrom } from "./keptAge";
import { requestPersistentStorage } from "./persist";
import { askWorker, hasWorker } from "./worker";

interface Kept {
  recipes: number;
  checkedAt: number;
}

/** "0.8 MB", "340 KB". */
export function sizeOf(bytes: number): string {
  return bytes >= 100_000
    ? `${(bytes / 1_000_000).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1_000))} KB`;
}

const recipesOf = (count: number) =>
  count === 1 ? "The one recipe" : `All ${count.toLocaleString()} recipes`;

/**
 * On Saved: whether every recipe is on this device, and from when; else the
 * button that keeps them, with what it downloads. The installed app keeps them
 * by itself (`KeepRecipes`).
 */
export function KeptHere() {
  const [kept, setKept] = useState<Kept | null>();
  const [offer, setOffer] = useState<LibraryAbout>();
  const [state, setState] = useState<"idle" | "keeping" | "failed">("idle");

  useEffect(() => {
    if (!hasWorker()) return;
    let left = false;
    void (async () => {
      const answer = await askWorker<{ about: Kept | null }>(
        { type: "book-about" },
        30_000,
      );
      if (left || !answer) return;
      setKept(answer.about);
      if (answer.about) return;
      const about = await fetch("/library/about")
        .then((response) => response.json() as Promise<LibraryAbout>)
        .catch(() => undefined);
      if (!left && about?.recipes) setOffer(about);
    })();
    return () => {
      left = true;
    };
  }, []);

  const keep = async () => {
    setState("keeping");
    void requestPersistentStorage();
    const answer = await askWorker<{ about: Kept | null }>(
      { type: "book", start: true, now: true },
      BOOK_ASK_MS,
    );
    setKept(answer?.about ?? null);
    setState(answer?.about ? "idle" : "failed");
  };

  if (!kept && !offer) return null;
  return (
    <section
      aria-labelledby="kept-here"
      data-testid="kept-here"
      className="mx-auto w-full max-w-4xl px-4 pb-8 print:hidden"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-border bg-card p-4 text-card-foreground">
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="kept-here" className="m-0 font-display font-semibold">
            Recipes with no signal
          </h2>
          <p role="status" className="m-0 mt-1 text-sm text-muted-foreground">
            {kept ? (
              <>
                {recipesOf(kept.recipes)} {kept.recipes === 1 ? "is" : "are"} on
                this device, from {keptFrom(kept.checkedAt)}. Photos you haven’t
                seen yet need a signal.
              </>
            ) : state === "keeping" ? (
              "Keeping every recipe…"
            ) : state === "failed" ? (
              "That didn’t work. Try again on a better signal."
            ) : (
              "The ones you save or open are kept on this device. You can keep all of them."
            )}
          </p>
        </div>
        {!kept && offer && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={state === "keeping"}
            onClick={() => void keep()}
          >
            Keep all {offer.recipes.toLocaleString()}
            {offer.bytes ? ` (${sizeOf(offer.bytes)})` : ""}
          </Button>
        )}
      </div>
    </section>
  );
}
