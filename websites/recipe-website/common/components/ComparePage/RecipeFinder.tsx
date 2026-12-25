"use client";

import { useId, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { fetchContentDocument } from "../../context/contentFreshness";
import type { MassagedRecipeEntry } from "../../controller/data/read";
import { findNamed, likeNamed } from "../../util/compareRecipes";

const SHOWN = 8;
const NONE: MassagedRecipeEntry[] = [];

/** Finding a recipe to set beside the others, those like the first offered. */
export function RecipeFinder({
  chosen,
  like,
  busy,
  onAdd,
}: {
  chosen: readonly string[];
  /** The first recipe's name. */
  like?: string;
  busy: boolean;
  onAdd: (slug: string, name: string) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  /* The search's own copy of the list, by its key, without the search: names
   * are all this looks through. */
  const {
    data: allRecipes = NONE,
    status,
    refetch,
  } = useQuery({
    queryKey: ["recipes"],
    queryFn: () =>
      fetchContentDocument<MassagedRecipeEntry[]>("recipes", "/search/all"),
    staleTime: Infinity,
  });
  const typed = query.trim() !== "";
  const found = useMemo(() => {
    const others = allRecipes.filter(({ slug }) => !chosen.includes(slug));
    if (typed) return findNamed(others, query);
    return like ? likeNamed(others, like) : [];
  }, [allRecipes, chosen, query, typed, like]);
  const shown = found.slice(0, SHOWN);
  return (
    <div className="flex max-w-2xl flex-col gap-2 print:hidden">
      <label htmlFor={id} className="text-sm font-medium">
        {chosen.length === 0 ? "Find a recipe" : "Add another"}
      </label>
      <Input
        id={id}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Pumpkin pie, daiquiri…"
        autoComplete="off"
        className="h-11 bg-card"
      />
      {status === "error" ? (
        <p role="alert" className="m-0 flex flex-wrap items-center gap-3">
          Couldn&apos;t read the list of recipes.
          <Button
            type="button"
            variant="outline"
            onClick={() => void refetch()}
          >
            Try again
          </Button>
        </p>
      ) : (
        <>
          <p role="status" className="m-0 text-sm text-muted-foreground">
            {status === "pending" && typed
              ? "Reading the recipes…"
              : typed && found.length === 0
                ? "No other recipe has that name."
                : found.length > SHOWN
                  ? `${found.length} recipes. Type more of the name to narrow them.`
                  : !typed && shown.length > 0
                    ? "Others like it:"
                    : ""}
          </p>
          {shown.length > 0 && (
            <ul
              aria-label="Recipes to add"
              className="m-0 flex list-none flex-col p-0"
            >
              {shown.map(({ slug, name }) => (
                <li
                  key={slug}
                  className="border-t border-border first:border-t-0"
                >
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Add ${name}`}
                    onClick={() => {
                      setQuery("");
                      onAdd(slug, name);
                    }}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-sm px-1 py-2 text-left hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
                  >
                    <Plus aria-hidden className="size-4 shrink-0" />
                    <span className="min-w-0 grow">{name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
