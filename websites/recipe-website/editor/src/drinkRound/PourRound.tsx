"use client";

import Link from "next/link";
import { useId, type ReactNode } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import { useScreenWakeLock } from "recipe-website-common/components/View/WakeLock";
import { DRINK_METHOD_LABELS } from "recipe-website-common/controller/types";
import {
  glassCount,
  type Round,
  type RoundPour,
} from "recipe-website-common/util/round";

/** A line to tick, big enough to read and hit with a jigger in hand. */
function Tick({
  done,
  onChange,
  children,
}: {
  done: boolean;
  onChange: (done: boolean) => void;
  children: ReactNode;
}) {
  return (
    <li className="border-t border-border first:border-t-0">
      <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2 text-lg leading-snug">
        <input
          type="checkbox"
          checked={done}
          onChange={(event) => onChange(event.target.checked)}
          className="size-6 shrink-0 accent-primary"
        />
        <span
          className={cn(
            "min-w-0 grow",
            done && "text-muted-foreground line-through",
          )}
        >
          {children}
        </span>
      </label>
    </li>
  );
}

function PourCard({
  pour: { drink, count, pours, steps },
  isDone,
  onTick,
}: {
  pour: RoundPour;
  isDone: (key: string) => boolean;
  onTick: (key: string, done: boolean) => void;
}) {
  const id = useId();
  const how = [
    drink.method ? DRINK_METHOD_LABELS[drink.method] : "",
    drink.glass,
    drink.ice && !/^none/i.test(drink.ice)
      ? /^up$/i.test(drink.ice)
        ? "no ice in the glass"
        : `ice: ${drink.ice}`
      : "",
  ].filter(Boolean);
  return (
    <section
      aria-labelledby={id}
      data-testid="round-drink"
      className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 text-card-foreground sm:p-5"
    >
      <h3
        id={id}
        className="m-0 font-display text-2xl leading-tight font-semibold"
      >
        {drink.makes === null
          ? count === 1
            ? "A batch of "
            : `${count} batches of `
          : `${count} × `}
        {drink.name}
      </h3>
      <p className="m-0 text-muted-foreground">
        {[...how, drink.makes === null ? `makes ${drink.yield}` : ""]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <ul className="m-0 list-none p-0">
        {pours.map(({ text, each }, i) => {
          const key = `${drink.slug}:${i}`;
          return (
            <Tick
              key={key}
              done={isDone(key)}
              onChange={(done) => onTick(key, done)}
            >
              {text}{" "}
              {each && (
                <span className="text-base text-muted-foreground">
                  ({each} each)
                </span>
              )}
            </Tick>
          );
        })}
      </ul>
      {drink.garnish && <p className="m-0">Garnish: {drink.garnish}</p>}
      {steps.length > 0 && (
        <details>
          <summary className="flex min-h-10 cursor-pointer items-center font-medium">
            How it&apos;s made
          </summary>
          <ol className="m-0 flex flex-col gap-1.5 pt-1 pl-5">
            {steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
          <p className="mt-2 mb-0">
            <Link
              href={`/recipe/${drink.slug}`}
              className="text-primary underline-offset-4 hover:underline"
            >
              The whole recipe
            </Link>
          </p>
        </details>
      )}
    </section>
  );
}

/** The round, to pour from: what to get ready, then each drink. */
export function PourRound({
  round,
  done,
  onDone,
  onChange,
  onFinish,
}: {
  round: Round;
  done: readonly string[];
  onDone: (done: string[]) => void;
  onChange: () => void;
  onFinish: () => void;
}) {
  useScreenWakeLock();
  const ticked = new Set(done);
  const isDone = (key: string) => ticked.has(key);
  const onTick = (key: string, on: boolean) =>
    onDone(on ? [...done, key] : done.filter((each) => each !== key));
  const total = [
    round.drinks > 0
      ? `${round.drinks} ${round.drinks === 1 ? "drink" : "drinks"}`
      : "",
    round.batches > 0
      ? `${round.batches} ${round.batches === 1 ? "batch" : "batches"}`
      : "",
  ]
    .filter(Boolean)
    .join(" and ");
  const ready: { key: string; text: ReactNode }[] = [
    ...round.first.map(({ slug, name }) => ({
      key: `first:${slug}`,
      text: (
        <>
          Have{" "}
          <Link
            href={`/recipe/${slug}`}
            className="text-primary underline underline-offset-4"
          >
            {name}
          </Link>{" "}
          made
        </>
      ),
    })),
    ...round.glasses.map((glass) => ({
      key: `glass:${glass.label}`,
      text: glassCount(glass),
    })),
    ...(round.otherGlasses > 0
      ? [
          {
            key: "glass:other",
            text: `${round.otherGlasses} ${round.glasses.length > 0 ? "more " : ""}${round.otherGlasses === 1 ? "glass" : "glasses"}, any kind`,
          },
        ]
      : []),
    ...round.juice.map(({ fruit, ounces, fruits }) => ({
      key: `juice:${fruit}`,
      text: `Squeeze ${ounces} oz ${fruit} juice: about ${fruits} ${fruits === 1 || fruit === "grapefruit" ? fruit : `${fruit}s`}`,
    })),
    ...(round.ice ? [{ key: "ice", text: "Ice" }] : []),
    ...(round.getOut.length > 0
      ? [{ key: "out", text: `Get out: ${round.getOut.join(", ")}` }]
      : []),
  ];
  return (
    <div className="flex max-w-2xl flex-col gap-6" data-testid="round-pour">
      <section
        aria-labelledby="round-ready"
        data-testid="round-ready"
        className="flex flex-col gap-2"
      >
        <h2 id="round-ready" className="m-0 font-display text-xl font-semibold">
          Get ready for {total}
        </h2>
        <ul className="m-0 list-none p-0">
          {ready.map(({ key, text }) => (
            <Tick
              key={key}
              done={isDone(key)}
              onChange={(on) => onTick(key, on)}
            >
              {text}
            </Tick>
          ))}
        </ul>
      </section>
      <section aria-labelledby="round-make" className="flex flex-col gap-4">
        <div>
          <h2
            id="round-make"
            className="m-0 font-display text-xl font-semibold"
          >
            Make them
          </h2>
          {round.pours.length > 1 && (
            <p className="m-0 text-muted-foreground">
              In this order: stirred ones wait well, shaken and fizzy ones
              don&apos;t.
            </p>
          )}
        </div>
        {round.pours.map((pour) => (
          <PourCard
            key={pour.drink.slug}
            pour={pour}
            isDone={isDone}
            onTick={onTick}
          />
        ))}
      </section>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="lg" onClick={() => onDone([])}>
          Same again
        </Button>
        <Button type="button" size="lg" variant="outline" onClick={onChange}>
          Change the round
        </Button>
        <Button type="button" size="lg" variant="ghost" onClick={onFinish}>
          New round
        </Button>
      </div>
    </div>
  );
}
