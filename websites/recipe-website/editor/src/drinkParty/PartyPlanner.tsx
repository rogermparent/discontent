"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  AddLinesToList,
  type AddToList,
  type CreateList,
} from "recipe-website-common/components/ShoppingPage/AddToShopping";
import type { DrinkChoice } from "recipe-website-common/controller/data/readDrinkMenu";
import { drinkMenu, drinkParty } from "recipe-website-common/state/kinds";
import { useAppState } from "recipe-website-common/state/useAppState";
import {
  houseDrinks,
  makeParty,
  NEW_PARTY,
  rulesOf,
  type PartyDrink,
  type PartyItem,
  type PartyMade,
  type PartyPlan,
  type PartyRow,
} from "recipe-website-common/util/partyAmounts";
import type { ShoppingListSummary } from "recipe-website-common/util/shoppingLists";
import { DrinkFinder } from "../drinkMenu/DrinkFinder";
import { NumberField } from "./NumberField";
import { PartyRulesForm } from "./PartyRulesForm";

const MOST_PEOPLE = 500;
const MOST_DRINKS = 5000;

const drinksWord = (count: number) =>
  `${count} ${count === 1 ? "drink" : "drinks"}`;

/** What the counts leave out or go over, when some were typed in. */
function gap(
  what: string,
  { wanted, planned }: { wanted: number; planned: number },
): string | undefined {
  if (planned === wanted) return undefined;
  return planned < wanted
    ? `${drinksWord(wanted - planned)} ${what} short of what the hours come to.`
    : `${drinksWord(planned - wanted)} ${what} more than the hours come to.`;
}

function ServedRow({
  row: { drink, count, typed },
  onCount,
  onRemove,
}: {
  row: PartyRow;
  onCount: (count: number | undefined) => void;
  onRemove: () => void;
}) {
  return (
    <li className="flex items-center gap-2 border-t border-border py-1.5">
      <span className="flex min-w-0 grow flex-col">
        <span className="font-medium">{drink.name}</span>
        <span className="text-sm text-muted-foreground">
          {[
            drink.zeroProof ? "Zero-proof" : "",
            drink.guessed ? `about ${drink.glasses} glasses a batch` : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        {typed && (
          <button
            type="button"
            className="min-h-6 self-start text-sm text-primary underline underline-offset-4"
            onClick={() => onCount(undefined)}
          >
            Back to an even share
            <span className="sr-only"> of {drink.name}</span>
          </button>
        )}
      </span>
      <NumberField
        aria-label={`How many ${drink.name}`}
        value={count}
        max={MOST_DRINKS}
        onChange={onCount}
        className="w-18 shrink-0"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-11 shrink-0"
        aria-label={`Take off ${drink.name}`}
        onClick={onRemove}
      >
        <X aria-hidden />
      </Button>
    </li>
  );
}

/**
 * `/drinks/party`: people and hours in, a buying list out. The party is kept
 * in this browser (`drinkParty`); nothing is written until the list is added.
 */
export function PartyPlanner({
  choices,
  drinks,
  made,
  add,
  lists,
  createList,
}: {
  choices: DrinkChoice[];
  drinks: PartyDrink[];
  made: Record<string, PartyMade>;
  add: AddToList;
  lists?: ShoppingListSummary[];
  createList?: CreateList;
}) {
  const id = useId();
  const [kept, keep] = useAppState(drinkParty);
  const [menu] = useAppState(drinkMenu);
  const [finding, setFinding] = useState(false);
  const plan = kept ?? NEW_PARTY;
  const change = (next: Partial<PartyPlan>) => keep({ ...plan, ...next });
  const bySlug = useMemo(
    () => new Map(drinks.map((drink) => [drink.id, drink])),
    [drinks],
  );
  const party = makeParty(plan, bySlug, made);
  const rules = rulesOf(plan);

  const served = new Set(plan.items.map((item) => item.id));
  const serve = (ids: readonly string[]) =>
    change({
      items: [
        ...plan.items,
        ...ids
          .filter((each) => !served.has(each))
          .map((each): PartyItem => ({ id: each })),
      ],
    });
  const setCount = (item: string, count: number | undefined) =>
    change({
      items: plan.items.map((each) =>
        each.id === item
          ? { id: item, ...(count === undefined ? {} : { count }) }
          : each,
      ),
    });
  const onMenu = (menu?.drinks ?? []).filter(
    (slug) => bySlug.has(slug) && !served.has(slug),
  );
  const house = houseDrinks(rules).filter((each) => !served.has(each.id));
  const off = new Set(plan.off);
  const buying = party.buy.filter(({ key }) => !off.has(key));
  const sober = Math.min(plan.sober, plan.people);
  const notes = [
    party.alcohol.wanted > 0 &&
    !party.rows.some(({ drink }) => !drink.zeroProof)
      ? "Nothing with alcohol is being served."
      : gap("with alcohol", party.alcohol),
    party.zeroProof.wanted > 0 &&
    !party.rows.some(({ drink }) => drink.zeroProof)
      ? `Nothing here for the ${sober} not drinking alcohol. Add a zero-proof drink.`
      : gap("without alcohol", party.zeroProof),
  ].filter(Boolean);

  return (
    <>
      <div className="mb-8">
        <h1 className="mt-0 mb-1 text-2xl font-bold">Drinks for a party</h1>
        <p className="m-0 max-w-prose text-muted-foreground">
          Say who&apos;s coming and for how long, and get what to buy.
        </p>
      </div>
      <div className="grid items-start gap-10 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-10">
          <section
            aria-labelledby={`${id}-who`}
            className="flex flex-col gap-4"
          >
            <h2
              id={`${id}-who`}
              className="m-0 font-display text-xl font-semibold"
            >
              Who&apos;s coming
            </h2>
            <div className="flex flex-wrap gap-4">
              {(
                [
                  ["people", "People", 1, MOST_PEOPLE],
                  ["sober", "Not drinking alcohol", 0, plan.people],
                  ["hours", "Hours", 1, 24],
                ] as const
              ).map(([key, label, min, max]) => (
                <div key={key} className="flex flex-col gap-1.5">
                  <label
                    htmlFor={`${id}-${key}`}
                    className="text-sm font-medium"
                  >
                    {label}
                  </label>
                  <NumberField
                    id={`${id}-${key}`}
                    value={key === "sober" ? sober : plan[key]}
                    min={min}
                    max={max}
                    onChange={(value) => change({ [key]: value })}
                    className="w-24"
                  />
                </div>
              ))}
            </div>
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={plan.toast}
                onChange={(event) => change({ toast: event.target.checked })}
                className="size-5 shrink-0 accent-primary"
              />
              A sparkling toast for everyone as well
            </label>
            <p className="m-0" role="status" data-testid="party-total">
              {drinksWord(party.alcohol.wanted + party.zeroProof.wanted)} in all
              {sober > 0 && `, ${party.zeroProof.wanted} without alcohol`}:
              about {party.each} each, so nobody runs out.
            </p>
          </section>

          <section
            aria-labelledby={`${id}-serve`}
            className="flex flex-col gap-4"
          >
            <div>
              <h2
                id={`${id}-serve`}
                className="m-0 font-display text-xl font-semibold"
              >
                What you&apos;re serving
              </h2>
              <p className="m-0 text-sm text-muted-foreground">
                Shared out evenly. Type a number to change one, and the rest
                make up the difference.
              </p>
            </div>
            {party.rows.length > 0 && (
              <ul aria-labelledby={`${id}-serve`} className="m-0 list-none p-0">
                {party.rows.map((row) => (
                  <ServedRow
                    key={row.drink.id}
                    row={row}
                    onCount={(count) => setCount(row.drink.id, count)}
                    onRemove={() =>
                      change({
                        items: plan.items.filter(
                          (item) => item.id !== row.drink.id,
                        ),
                      })
                    }
                  />
                ))}
              </ul>
            )}
            {notes.map((note) => (
              <p key={note as string} className="m-0 text-sm font-medium">
                {note}
              </p>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                className="h-11"
                aria-expanded={finding}
                onClick={() => setFinding(!finding)}
              >
                {finding ? "Done adding" : "Add your own drinks"}
              </Button>
              {onMenu.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() => serve(onMenu)}
                >
                  <Plus aria-hidden />
                  {drinksWord(onMenu.length)} from your guests&apos; menu
                </Button>
              )}
              {house.map((each) => (
                <Button
                  key={each.id}
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() => serve([each.id])}
                >
                  <Plus aria-hidden />
                  {each.name}
                </Button>
              ))}
            </div>
            {finding && (
              <DrinkFinder
                drinks={choices}
                chosen={served}
                full={false}
                onAdd={(slug) => serve([slug])}
              />
            )}
          </section>
        </div>

        <div className="flex min-w-0 flex-col gap-10">
          <section
            aria-labelledby={`${id}-buy`}
            data-testid="party-buy"
            className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4 text-card-foreground sm:p-5"
          >
            <div>
              <h2
                id={`${id}-buy`}
                className="m-0 font-display text-xl font-semibold"
              >
                What to buy
              </h2>
              <p className="m-0 text-sm text-muted-foreground">
                Untick what you have. Bottles are 750 ml.
              </p>
            </div>
            <ul aria-labelledby={`${id}-buy`} className="m-0 list-none p-0">
              {party.buy.map(({ key, text, note }) => (
                <li
                  key={key}
                  className="border-t border-border first:border-t-0"
                >
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5">
                    <input
                      type="checkbox"
                      checked={!off.has(key)}
                      onChange={(event) =>
                        change({
                          off: event.target.checked
                            ? plan.off.filter((each) => each !== key)
                            : [...plan.off, key],
                        })
                      }
                      className="size-5 shrink-0 accent-primary"
                    />
                    <span className="min-w-0 grow">
                      {text}
                      {note && (
                        <span className="text-sm text-muted-foreground">
                          {" "}
                          ({note})
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <AddLinesToList
              items={buying.map(({ text }) => text)}
              label={`Add ${buying.length} to the shopping list`}
              name="Drinks for a party"
              add={add}
              {...(lists ? { lists } : {})}
              {...(createList ? { createList } : {})}
            />
            {party.make.length > 0 && (
              <div>
                <h3 className="mt-0 mb-1 text-base font-semibold">
                  Make ahead
                </h3>
                <ul className="m-0 list-none p-0">
                  {party.make.map(({ slug, name, text }) => (
                    <li key={slug}>
                      <Link
                        href={`/recipe/${slug}`}
                        className="text-primary underline underline-offset-4"
                      >
                        {name}
                      </Link>
                      : {text}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
          <PartyRulesForm
            rules={rules}
            changed={Object.keys(plan.rules).length > 0}
            onChange={(next) => change({ rules: next })}
          />
          {kept && (
            <Button
              type="button"
              variant="ghost"
              className="h-11 self-start"
              onClick={() => keep(undefined)}
            >
              Start over
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
