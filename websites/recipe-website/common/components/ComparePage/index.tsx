"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  COMPARE_MAX,
  COMPARE_PARAM,
  COMPARE_SIZE_PARAM,
  compareFacts,
  compareHref,
  compareRows,
  compareScales,
  compareSizeNote,
  compareSizes,
  compareSlugs,
  compareSummary,
  type CompareSide,
  type CompareSize,
} from "../../util/compareRecipes";
import { compareSetHref } from "../../util/compareSetLink";
import { PureRecipeImage } from "../RecipeImage/PureRecipeImage";
import { CompareTable } from "./CompareTable";
import { RecipeFinder } from "./RecipeFinder";

/** The link's recipes as read, by the slug it has; null when it's gone. */
export type CompareRead = Readonly<Record<string, CompareSide | null>>;

function sizeName(size: CompareSize, drinks: boolean): string {
  switch (size) {
    case "pour":
      return "Same pour";
    case "flour":
      return "Same flour";
    case "servings":
      return drinks ? "Same number of drinks" : "Same servings";
    default:
      return "As written";
  }
}

/** One recipe picked: its photo, and taking it out or measuring from it. */
function Picked({
  side,
  first,
  onFirst,
  onRemove,
}: {
  side: CompareSide;
  first: boolean;
  onFirst: () => void;
  onRemove: () => void;
}) {
  const { slug, name, image } = side;
  return (
    <li className="flex max-w-full min-w-0 items-center gap-2 rounded-lg border border-border bg-card py-1 pr-1 pl-2 text-card-foreground">
      {image && (
        <PureRecipeImage
          slug={slug}
          image={image}
          alt=""
          width={400}
          height={600}
          className="size-10 shrink-0 rounded-md object-cover"
          fallback={null}
        />
      )}
      <span className="min-w-0 truncate text-sm font-medium">{name}</span>
      {!first && (
        <Button
          type="button"
          variant="ghost"
          className="h-11 shrink-0 px-2"
          aria-label={`Put first: ${name}`}
          onClick={onFirst}
        >
          Put first
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-11 shrink-0"
        aria-label={`Remove ${name}`}
        onClick={onRemove}
      >
        <X aria-hidden />
      </Button>
    </li>
  );
}

/**
 * `/compare`: two to four recipes side by side. The link has them all
 * (`?r=a,b`), so it can be kept or sent, and Back undoes a change.
 */
export function ComparePage({
  read,
  reading = false,
  trouble,
  onRetry,
  inBrowser = false,
  canFold = false,
  canExplain = false,
}: {
  read: CompareRead;
  /** The recipes are on their way. */
  reading?: boolean;
  /** Why they couldn't be read. */
  trouble?: string;
  onRetry?: () => void;
  /** The page reads its recipes itself: a change asks no server. */
  inBrowser?: boolean;
  /** Two that are one recipe can be folded: the owner's, in the editor. */
  canFold?: boolean;
  /** The curator can take these, or more of them, further: the owner's. */
  canExplain?: boolean;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [onlyDiffering, setOnlyDiffering] = useState(false);
  const [said, setSaid] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  const link = params.get(COMPARE_PARAM);
  const asked = useMemo(() => compareSlugs(link), [link]);
  const sides = useMemo(() => {
    const found = asked.flatMap((slug) => read[slug] ?? []);
    /* A link may name one recipe by its old address and its new. */
    return found.filter(
      ({ slug }, index) =>
        found.findIndex((each) => each.slug === slug) === index,
    );
  }, [asked, read]);
  const gone = asked.filter((slug) => read[slug] === null).length;

  const sizes = useMemo(() => compareSizes(sides), [sides]);
  const wanted = params.get(COMPARE_SIZE_PARAM);
  const size = sizes.find((each) => each === wanted) ?? sizes[0];
  const table = useMemo(() => {
    const scales = compareScales(sides, size);
    return {
      scales,
      facts: compareFacts(sides),
      rows: compareRows(sides, scales),
      summary: compareSummary(sides, scales),
    };
  }, [sides, size]);

  const slugs = sides.map(({ slug }) => slug);
  const go = (next: readonly string[], nextSize?: CompareSize) => {
    const href = compareHref(next, nextSize);
    if (inBrowser) window.history.pushState(null, "", href);
    else startTransition(() => router.push(href, { scroll: false }));
  };
  const chosenSize = wanted === size ? size : undefined;
  const busy = pending || reading;
  const drinks = sides.every(({ drink }) => drink);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1
          ref={heading}
          tabIndex={-1}
          className="mt-0 mb-1 text-2xl font-bold outline-none"
        >
          Compare recipes
        </h1>
        <p className="m-0 max-w-prose text-muted-foreground">
          Two to four side by side, ingredient by ingredient, brought to the
          same size.
        </p>
      </div>

      {sides.length > 0 && (
        <ul
          aria-label="Recipes compared"
          className="m-0 flex list-none flex-wrap gap-2 p-0 print:hidden"
        >
          {sides.map((side, index) => (
            <Picked
              key={side.slug}
              side={side}
              first={index === 0}
              onFirst={() => {
                go(
                  [side.slug, ...slugs.filter((slug) => slug !== side.slug)],
                  chosenSize,
                );
                setSaid(
                  `${side.name} is first: the others are set against it.`,
                );
                heading.current?.focus({ preventScroll: true });
              }}
              onRemove={() => {
                go(
                  slugs.filter((slug) => slug !== side.slug),
                  chosenSize,
                );
                setSaid(`${side.name} removed.`);
                /* The button pressed is gone. */
                heading.current?.focus({ preventScroll: true });
              }}
            />
          ))}
        </ul>
      )}
      <p role="status" className="sr-only">
        {said}
      </p>
      {gone > 0 && (
        <p className="m-0">
          {gone === 1
            ? "One recipe in this link isn't here any more."
            : `${gone} recipes in this link aren't here any more.`}
        </p>
      )}
      {trouble && (
        <p role="alert" className="m-0 flex flex-wrap items-center gap-3">
          {trouble}
          {onRetry && (
            <Button type="button" variant="outline" onClick={onRetry}>
              Try again
            </Button>
          )}
        </p>
      )}
      {busy && !trouble && asked.length > 0 && (
        <p className="m-0 text-muted-foreground">Reading the recipes…</p>
      )}

      {sides.length < COMPARE_MAX ? (
        <RecipeFinder
          chosen={slugs}
          like={sides[0]?.name}
          busy={busy}
          onAdd={(slug, name) => {
            go([...slugs, slug], chosenSize);
            setSaid(`${name} added.`);
            heading.current?.focus({ preventScroll: true });
          }}
        />
      ) : (
        <p className="m-0 text-sm text-muted-foreground print:hidden">
          Four is the most. Remove one to add another
          {canExplain ? (
            <>
              , or{" "}
              <Link
                href={compareSetHref(slugs)}
                prefetch={false}
                className="underline underline-offset-4"
              >
                compare more than four
              </Link>
            </>
          ) : null}
          .
        </p>
      )}

      {sides.length > 1 && (
        <>
          <section
            aria-labelledby="compare-differs"
            className="flex max-w-3xl flex-col gap-2 rounded-lg border border-border bg-card p-4 text-card-foreground"
          >
            <h2 id="compare-differs" className="m-0 text-lg font-semibold">
              Next to {sides[0].name}
            </h2>
            {sides.slice(1).map(({ slug, name }, index) => (
              <p key={slug} className="m-0" data-testid="compare-summary">
                <strong className="font-semibold">{name}:</strong>{" "}
                {table.summary[index + 1]}
              </p>
            ))}
            {canExplain && (
              <Button
                asChild
                variant="outline"
                className="min-h-11 self-start print:hidden"
              >
                <Link
                  href={compareSetHref(slugs)}
                  prefetch={false}
                  data-testid="compare-explain"
                >
                  Explain the differences
                </Link>
              </Button>
            )}
            {canFold && sides.length === 2 && (
              <Button
                asChild
                variant="outline"
                className="min-h-11 self-start print:hidden"
              >
                <Link
                  href={`/duplicates?${new URLSearchParams({ keep: slugs[0], fold: slugs[1] })}`}
                  prefetch={false}
                  data-testid="compare-twins"
                >
                  Same recipe?
                </Link>
              </Button>
            )}
          </section>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              {sizes.length > 1 && (
                <div
                  role="group"
                  aria-label="Size to compare at"
                  className="flex flex-wrap gap-2"
                >
                  {sizes.map((each) => (
                    <Button
                      key={each}
                      type="button"
                      className="h-11"
                      variant={each === size ? "default" : "outline"}
                      aria-pressed={each === size}
                      onClick={() =>
                        /* Same recipes, other arithmetic: nothing to read. */
                        window.history.replaceState(
                          null,
                          "",
                          compareHref(slugs, each),
                        )
                      }
                    >
                      {sizeName(each, drinks)}
                    </Button>
                  ))}
                </div>
              )}
              <label className="flex min-h-11 cursor-pointer items-center gap-2 px-1">
                <input
                  type="checkbox"
                  checked={onlyDiffering}
                  onChange={(event) => setOnlyDiffering(event.target.checked)}
                  className="size-5 accent-primary"
                />
                Only what differs
              </label>
            </div>
            <p className="m-0 text-muted-foreground" data-testid="compare-size">
              {compareSizeNote(sides, size)}
              {sizes.length === 1 &&
                " One of them doesn't say how much it makes, so they can't be brought to one size."}
              {sides.some(({ firstOptions }) => firstOptions) &&
                " A recipe with choices is counted with the first of each."}
            </p>
          </div>
          <CompareTable
            sides={sides}
            scales={table.scales}
            facts={
              onlyDiffering
                ? table.facts.filter(({ differs }) => differs)
                : table.facts
            }
            rows={
              onlyDiffering
                ? table.rows.filter(({ same }) => !same)
                : table.rows
            }
          />
        </>
      )}
    </div>
  );
}
