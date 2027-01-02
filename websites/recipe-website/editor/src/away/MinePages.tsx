"use client";

import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { EmptyState } from "recipe-website-common/components/EmptyState";
import { THUMB_IMAGE } from "recipe-website-common/components/Homepage/RecipeThumb";
import { Monogram } from "recipe-website-common/components/Homepage/Monogram";
import { AwayPhoto } from "recipe-website-common/components/LibraryPages/photos";
import {
  NotHere,
  useTitle,
} from "recipe-website-common/components/LibraryPages/recipeAndPlan";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import type { Library } from "recipe-website-common/library/library";
import { findRecipe } from "recipe-website-common/library/views";
import { kitchenDiary } from "recipe-website-common/util/cookedEntry";
import { BookView } from "../books/BookView";
import { ShelfView } from "../books/ShelfView";
import { KitchenDiary } from "../cooked/KitchenDiary";
import { LeftoversPage } from "../leftovers/LeftoversPage";
import type { Mine } from "./mine";
import { useMineNow } from "./useMineNow";
import type { BookPage } from "./pages";

/*
 * The owner's own pages with the editor out of reach, from the copy the app
 * keeps for them alone (`mine.ts`) and with what waits on the device in it
 * (`useMineNow`). A device with no such copy says so.
 */

export type MinePage = Extract<
  BookPage,
  { kind: "leftovers" | "made" | "books" | "book" }
>;

interface Drawn {
  library: Library;
  mine: Mine;
}

/** A small square: the recipe's photo, where it can be had, or its initial. */
function Picture({
  library,
  recipe,
  name,
}: {
  library: Library;
  recipe?: string;
  name: string;
}) {
  const found = recipe ? findRecipe(library, recipe) : undefined;
  const initial = <Monogram label={name} small />;
  return found?.recipe.image ? (
    <AwayPhoto
      of="recipe"
      slug={found.slug}
      image={found.recipe.image}
      alt=""
      {...THUMB_IMAGE}
      className="h-full w-full object-cover"
      fallback={initial}
    />
  ) : (
    initial
  );
}

function LeftoversAway({ library, mine }: Drawn) {
  useTitle("Leftovers");
  const now = useMineNow(library, mine)!;
  return (
    <PageMain>
      <PageSection maxWidth="none" className="px-0 py-0 sm:px-4" grow>
        <LeftoversPage
          drawn
          today={now.today}
          entries={now.leftovers.map((entry) => ({
            ...entry,
            picture: (
              <Picture
                library={library}
                recipe={entry.recipe}
                name={entry.name}
              />
            ),
          }))}
        />
      </PageSection>
    </PageMain>
  );
}

function DiaryAway({ library, mine }: Drawn) {
  useTitle("Kitchen diary");
  const asked = useSearchParams().get("month") ?? undefined;
  const now = useMineNow(library, mine)!;
  const { months, month, entries } = useMemo(
    () => kitchenDiary(now.cooked, asked),
    [now.cooked, asked],
  );
  const photos = mine.cooked.some(
    ({ photo, date }) => photo && date.slice(0, 7) === month,
  );
  return (
    <PageMain>
      <PageSection maxWidth="none" className="py-0" grow>
        {photos && (
          <p
            className="mx-auto w-full max-w-xl pt-4 text-sm text-muted-foreground"
            data-testid="diary-photos-away"
          >
            Your own photos open when the editor is back.
          </p>
        )}
        <KitchenDiary
          key={month}
          months={months}
          month={month}
          year={now.today.slice(0, 4)}
          entries={entries.map((entry) => ({
            ...entry,
            open: findRecipe(library, entry.recipe) !== undefined,
            picture: (
              <Picture
                library={library}
                recipe={entry.recipe}
                name={entry.name}
              />
            ),
          }))}
        />
      </PageSection>
    </PageMain>
  );
}

function ShelfAway({ mine }: Drawn) {
  useTitle("Your cookbooks");
  const query = (useSearchParams().get("q") ?? "").trim();
  return (
    <ShelfView
      books={mine.books}
      unreadable={mine.unreadableBooks}
      query={query}
      onSearch={(q) =>
        window.history.pushState(
          null,
          "",
          q ? `/books?q=${encodeURIComponent(q)}` : "/books",
        )
      }
    />
  );
}

function BookAway({ mine, id }: Drawn & { id: string }) {
  const book = mine.books.find((each) => each.id === id);
  useTitle(book?.title ?? "Cookbook");
  return book ? <BookView book={book} /> : <NotHere what="cookbook" />;
}

/** This device never kept the owner's own: nobody has opened the app at home. */
function NoneHere() {
  useTitle("Not here");
  return (
    <PageMain>
      <PageSection grow>
        <div data-testid="mine-not-here">
          <EmptyState
            title="This isn’t on this device yet"
            message="It is kept once you’ve opened the app at home, signed in. It opens when the editor is back."
          />
        </div>
      </PageSection>
    </PageMain>
  );
}

export function MineView({
  library,
  mine,
  page,
}: {
  library: Library;
  mine: Mine | undefined;
  page: MinePage;
}) {
  if (!mine) return <NoneHere />;
  switch (page.kind) {
    case "leftovers":
      return <LeftoversAway library={library} mine={mine} />;
    case "made":
      return <DiaryAway library={library} mine={mine} />;
    case "books":
      return <ShelfAway library={library} mine={mine} />;
    case "book":
      return <BookAway library={library} mine={mine} id={page.id} />;
  }
}
