"use client";

import { useEffect, useMemo, useRef } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { DrinkChoice } from "recipe-website-common/controller/data/readDrinkMenu";
import {
  drinkMenu,
  drinkRound,
  type DrinkRoundState,
} from "recipe-website-common/state/kinds";
import { useAppState } from "recipe-website-common/state/useAppState";
import {
  addToRound,
  makeRound,
  ROUND_COUNT_LIMIT,
  type RoundDrink,
  type RoundItem,
} from "recipe-website-common/util/round";
import { DrinkFinder } from "../drinkMenu/DrinkFinder";
import { GuestOrders } from "./GuestOrders";
import { PourRound } from "./PourRound";

const EMPTY: DrinkRoundState = { items: [], pouring: false, done: [] };

/**
 * `/drinks/round`: how many of which drinks, then one screen to make them
 * all from. The round is kept in this browser for the evening (`drinkRound`),
 * so a locked phone or a reload comes back to it.
 */
export function RoundMaker({
  choices,
  drinks,
}: {
  choices: DrinkChoice[];
  drinks: RoundDrink[];
}) {
  const [kept, keep] = useAppState(drinkRound);
  const [menu] = useAppState(drinkMenu);
  const state = kept ?? EMPTY;
  const bySlug = useMemo(
    () => new Map(drinks.map((drink) => [drink.slug, drink])),
    [drinks],
  );
  const items = state.items.filter(({ slug }) => bySlug.has(slug));
  const setItems = (next: RoundItem[]) =>
    keep({
      items: next.filter(({ count }) => count > 0),
      pouring: false,
      done: [],
    });
  const add = (more: RoundItem[]) => setItems(addToRound(items, more));

  const heading = useRef<HTMLHeadingElement>(null);
  const pouring = state.pouring && items.length > 0;
  const was = useRef(pouring);
  /* One screen for another: start at its top, for a screen reader too. */
  useEffect(() => {
    if (was.current === pouring) return;
    was.current = pouring;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [pouring]);

  const title = (
    <h1
      ref={heading}
      tabIndex={-1}
      className="mt-0 mb-1 text-2xl font-bold outline-none"
    >
      {pouring ? "Your round" : "Mix a round"}
    </h1>
  );

  if (pouring) {
    return (
      <>
        <div className="mb-6">{title}</div>
        <PourRound
          round={makeRound(items, bySlug)}
          done={state.done}
          onDone={(done) => keep({ ...state, done })}
          onChange={() => keep({ ...state, pouring: false })}
          onFinish={() => keep(undefined)}
        />
      </>
    );
  }

  const onMenu = (menu?.drinks ?? []).filter((slug) => bySlug.has(slug));
  const inRound = new Set(items.map(({ slug }) => slug));
  const total = items.reduce((sum, { count }) => sum + count, 0);
  return (
    <>
      <div className="mb-8">
        {title}
        <p className="m-0 max-w-prose text-muted-foreground">
          Say how many of each, and get one screen to make them all from.
        </p>
      </div>
      <div className="grid items-start gap-10 lg:grid-cols-2">
        <section
          aria-labelledby="round-items"
          className="flex min-w-0 flex-col gap-4"
        >
          <h2
            id="round-items"
            className="m-0 font-display text-xl font-semibold"
          >
            The round
          </h2>
          {items.length === 0 ? (
            <p className="m-0 text-muted-foreground">
              Nothing in it yet. Add a drink.
            </p>
          ) : (
            <>
              <ul aria-label="The round" className="m-0 list-none p-0">
                {items.map(({ slug, count }) => {
                  const drink = bySlug.get(slug)!;
                  return (
                    <li
                      key={slug}
                      className="flex items-center gap-2 border-t border-border py-1.5"
                    >
                      <span className="flex min-w-0 grow flex-col">
                        <span className="font-medium">{drink.name}</span>
                        {drink.makes === null && (
                          <span className="text-sm text-muted-foreground">
                            By the batch: {drink.yield}
                          </span>
                        )}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-11"
                        aria-label={`One less ${drink.name}`}
                        onClick={() =>
                          setItems(
                            items.map((item) =>
                              item.slug === slug
                                ? { slug, count: count - 1 }
                                : item,
                            ),
                          )
                        }
                      >
                        <Minus aria-hidden />
                      </Button>
                      <span className="w-8 text-center font-mono text-lg tabular-nums">
                        {count}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-11"
                        disabled={count >= ROUND_COUNT_LIMIT}
                        aria-label={`One more ${drink.name}`}
                        onClick={() => add([{ slug, count: 1 }])}
                      >
                        <Plus aria-hidden />
                      </Button>
                    </li>
                  );
                })}
              </ul>
              <Button
                type="button"
                size="lg"
                className="self-start"
                onClick={() => keep({ items, pouring: true, done: [] })}
              >
                Make {total === 1 ? "it" : `all ${total}`}
              </Button>
            </>
          )}
          <GuestOrders drinks={drinks} onMenu={onMenu} onAdd={add} />
        </section>
        <section
          aria-labelledby="round-add"
          className="flex min-w-0 flex-col gap-4"
        >
          <h2 id="round-add" className="m-0 font-display text-xl font-semibold">
            Add drinks
          </h2>
          {onMenu.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="m-0 text-sm font-medium">
                On your guests&apos; menu
              </h3>
              <ul
                aria-label="On your guests' menu"
                className="m-0 flex list-none flex-wrap gap-2 p-0"
              >
                {onMenu.map((slug) => (
                  <li key={slug}>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11"
                      onClick={() => add([{ slug, count: 1 }])}
                    >
                      <Plus aria-hidden />
                      {bySlug.get(slug)!.name}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <DrinkFinder
            drinks={choices}
            chosen={inRound}
            full={false}
            onAdd={(slug) => add([{ slug, count: 1 }])}
          />
        </section>
      </div>
    </>
  );
}
