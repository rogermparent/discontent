import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@discontent/component-library/lib/utils";
import {
  BOOKLET_SIZES,
  type Booklet,
  type BookletRecipe,
  type BookletSize,
} from "../../util/booklet";
import { PrintButton } from "./PrintButton";
import "./booklet.css";

/**
 * A plan or a collection as a little cookbook (`util/booklet.ts`): a cover, the
 * contents, then the recipes, as sheets on the screen and pages on paper.
 *
 * The contents go by each recipe's number, not a page's: Chrome doesn't tell a
 * page where its own page breaks fell. A card has neither cover nor contents,
 * since it is one of a box of them.
 *
 * `photo` draws a recipe's picture and `cover` the book's; both have to load at
 * once, as one still waiting to be scrolled to prints as nothing.
 */
export function BookletPages({
  booklet,
  size,
  href,
  cover,
  photo,
}: {
  booklet: Booklet;
  size: BookletSize;
  /** The plan's own page. */
  href: string;
  cover?: ReactNode;
  photo: (recipe: BookletRecipe) => ReactNode;
}) {
  const { name, about, recipes, sheets, missing, cut } = booklet;
  const paper = BOOKLET_SIZES.find(({ value }) => value === size)!;
  const count = `${recipes.length} ${recipes.length === 1 ? "recipe" : "recipes"}`;
  return (
    <>
      <style>{`@page { size: ${paper.page}; margin: ${paper.margin}; }`}</style>
      <div className="mx-auto mb-6 max-w-2xl print:hidden">
        <Link href={href} className="text-sm underline underline-offset-2">
          Back to {name}
        </Link>
        <h2 className="mt-2 text-2xl font-bold">A little cookbook</h2>
        <p className="mt-1 text-muted-foreground">
          {count}, at the amounts this plan has.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <nav aria-label="Paper size" className="flex flex-wrap gap-1">
            {BOOKLET_SIZES.map(({ value, label }) => (
              <Link
                key={value}
                href={value === "letter" ? "?" : `?size=${value}`}
                scroll={false}
                replace
                aria-current={value === size ? "true" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-md border border-border px-3 text-sm font-medium",
                  value === size
                    ? "bg-primary text-primary-foreground"
                    : "bg-card hover:bg-muted",
                )}
              >
                {label}
              </Link>
            ))}
          </nav>
          {recipes.length > 0 && <PrintButton />}
        </div>
        {missing.length > 0 && (
          <p role="note" className="mt-3 text-sm">
            Left out, since they aren’t there any more: {missing.join(", ")}.
          </p>
        )}
        {cut && (
          <p role="note" className="mt-3 text-sm">
            This plan is longer than a book holds, so it stops at {count}.
          </p>
        )}
        {recipes.length === 0 && (
          <p className="mt-3">There is no recipe on it to print yet.</p>
        )}
      </div>
      {recipes.length > 0 && (
        <div
          className="booklet"
          data-size={size}
          data-testid="booklet"
          style={
            {
              "--sheet-width": paper.page.split(" ")[0],
              "--sheet-margin": paper.margin,
            } as React.CSSProperties
          }
        >
          {size !== "card" && (
            <>
              <section className="booklet-sheet booklet-cover">
                {cover}
                <h2>{name}</h2>
                {about && <p>{about}</p>}
                <p className="booklet-soft">{count}</p>
              </section>
              <section className="booklet-sheet">
                <h3>Contents</h3>
                <ol className="booklet-contents">
                  {recipes.map((recipe) => (
                    <li key={recipe.number}>
                      <span className="booklet-number booklet-soft">
                        {recipe.number}
                      </span>
                      <span>
                        {title(recipe)}
                        {recipe.label && (
                          <span className="booklet-soft">
                            {" · "}
                            {recipe.label}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            </>
          )}
          {sheets.map((sheet) => (
            <section key={sheet[0]} className="booklet-sheet">
              {sheet.map((index) => (
                <RecipePage
                  key={index}
                  recipe={recipes[index]}
                  photo={size === "card" ? undefined : photo(recipes[index])}
                />
              ))}
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function title({ name, variation }: BookletRecipe): string {
  return variation ? `${name} (${variation})` : name;
}

function RecipePage({
  recipe,
  photo,
}: {
  recipe: BookletRecipe;
  photo?: ReactNode;
}) {
  const { number, label, about, facts, scaled, notes, source } = recipe;
  return (
    <article className="booklet-recipe" data-testid="booklet-recipe">
      {photo}
      <p className="booklet-soft">
        {number}
        {label && ` · ${label}`}
      </p>
      <h3>{title(recipe)}</h3>
      {facts.length > 0 && <p className="booklet-soft">{facts.join(" · ")}</p>}
      {scaled && <p className="booklet-soft">{scaled}</p>}
      {about && <p style={{ marginTop: "0.5em" }}>{about}</p>}
      {recipe.ingredients.length > 0 && (
        <ul className="booklet-lines" aria-label="Ingredients">
          {recipe.ingredients.map(({ text, heading }, index) => (
            <li key={index} data-heading={heading}>
              {text}
            </li>
          ))}
        </ul>
      )}
      {recipe.steps.length > 0 && (
        <ol className="booklet-steps" aria-label="Steps">
          {recipe.steps.map(({ text, number: step }, index) => (
            <li key={index} data-heading={step === undefined || undefined}>
              {step !== undefined && (
                <span className="booklet-number booklet-soft">{step}</span>
              )}
              <span>{text}</span>
            </li>
          ))}
        </ol>
      )}
      {notes.length > 0 && (
        <>
          <h4>Notes</h4>
          <ul className="booklet-notes">
            {notes.map((note, index) => (
              <li key={index}>{note}</li>
            ))}
          </ul>
        </>
      )}
      {source && (
        <p className="booklet-soft" style={{ marginTop: "1em" }}>
          From {source}
        </p>
      )}
    </article>
  );
}
