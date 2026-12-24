"use client";

import { useId, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import type { DrinkChoice } from "recipe-website-common/controller/data/readDrinkMenu";
import { fold } from "recipe-website-common/util/fold";

/** Drinks shown before "Show more". */
const SHOWN = 8;

/** The drinks every word of `query` is found in, by name, kind or ingredient. */
export function findDrinks(
  drinks: readonly DrinkChoice[],
  query: string,
  zeroProofOnly: boolean,
): DrinkChoice[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return drinks.filter((drink) => {
    if (zeroProofOnly && !drink.zeroProof) return false;
    const text = fold(
      [
        drink.name,
        ...drink.meta,
        ...drink.in,
        drink.zeroProof ? "zero-proof" : "",
      ].join(" "),
    );
    return words.every((word) => text.includes(word));
  });
}

/** Finding a drink and adding it. */
export function DrinkFinder({
  drinks,
  chosen,
  full,
  onAdd,
}: {
  drinks: readonly DrinkChoice[];
  chosen: ReadonlySet<string>;
  /** No room for more. */
  full: boolean;
  onAdd: (slug: string) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [zeroProof, setZeroProof] = useState(false);
  const [all, setAll] = useState(false);
  const found = useMemo(
    () =>
      findDrinks(drinks, query, zeroProof).filter(
        ({ slug }) => !chosen.has(slug),
      ),
    [drinks, query, zeroProof, chosen],
  );
  const shown = all ? found : found.slice(0, SHOWN);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-sm font-medium">
          Find a drink
        </label>
        <div className="flex gap-2">
          <Input
            id={id}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setAll(false);
            }}
            placeholder="Negroni, sour, gin…"
            autoComplete="off"
            className="bg-card"
          />
          <Button
            type="button"
            variant={zeroProof ? "default" : "outline"}
            aria-pressed={zeroProof}
            onClick={() => {
              setZeroProof(!zeroProof);
              setAll(false);
            }}
          >
            Zero-proof
          </Button>
        </div>
      </div>
      {found.length === 0 ? (
        <p className="m-0 py-2 text-sm text-muted-foreground" role="status">
          {query || zeroProof
            ? "No other drink matches."
            : "Every drink is on the menu."}
        </p>
      ) : (
        <ul
          aria-label="Drinks to add"
          className="m-0 flex list-none flex-col p-0"
        >
          {shown.map((drink) => (
            <li
              key={drink.slug}
              className="flex items-center gap-3 border-t border-border py-1.5"
            >
              <span className="flex min-w-0 grow flex-col">
                <span className="font-medium">{drink.name}</span>
                <span className="text-sm text-muted-foreground">
                  {drink.zeroProof && (
                    <strong className="font-semibold text-foreground">
                      Zero-proof ·{" "}
                    </strong>
                  )}
                  {drink.in.join(", ")}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-10 shrink-0"
                disabled={full}
                aria-label={`Add ${drink.name}`}
                onClick={() => onAdd(drink.slug)}
              >
                <Plus aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {found.length > shown.length && (
        <Button
          type="button"
          variant="ghost"
          className="self-start"
          onClick={() => setAll(true)}
        >
          Show all {found.length}
        </Button>
      )}
    </div>
  );
}
