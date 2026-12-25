"use client";

import { useQueryClient } from "@tanstack/react-query";
import { BookmarkIcon, CookingPotIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  BOOKMARKS_STORAGE_KEY,
  useBookmarks,
} from "../../context/BookmarksContext";
import { appShell } from "../../shell/appShell";
import { appState } from "../../state/appState";
import { cookingNow } from "../../state/kinds";
import { parseBookmarks } from "../../util/bookmarkRefresh";
import { COOK_VIEW_PARAM } from "../../util/cookViewParam";
import { cookHref, dishPage, dishQuery } from "../CookingNow/cookingNow";
import { recipesCorpusQuery } from "../SearchForm/SearchContext";
import {
  useRegisterItemActions,
  type ItemAction,
  type MenuItem,
} from "./itemActions";

/** Read when the menu opens, so its row never says yesterday's. */
function isSaved(slug: string): boolean {
  try {
    return parseBookmarks(localStorage.getItem(BOOKMARKS_STORAGE_KEY)).some(
      (one) => one.slug === slug,
    );
  } catch {
    return false;
  }
}

const isCooking = (slug: string) =>
  (appState().get(cookingNow) ?? []).some((dish) => dish.slug === slug);

/**
 * The recipe's cook view: as it is being cooked if it is, else at the scale
 * and picks the held link carries (a plan's, say).
 */
export function cookFromLink({ slug, url }: MenuItem): string {
  const page = dishPage({ slug });
  if (isCooking(slug)) return cookHref(page);
  const query = dishQuery(new URL(url).search);
  return `${page}?${query ? `${query}&` : ""}${COOK_VIEW_PARAM}=1`;
}

/**
 * What anyone can do with a recipe from the app's own menu on its link: cook
 * it and save it, on both sites. What only an owner can is the editor's
 * `OwnerItemActions`. Each is on the recipe's own page too.
 */
export function RecipeItemActions() {
  const router = useRouter();
  const client = useQueryClient();
  const [, bookmarks] = useBookmarks();
  /* The rows stay the same ones, in their place; what they do is today's. */
  const latest = useRef({ router, client, bookmarks });
  useEffect(() => {
    latest.current = { router, client, bookmarks };
  });

  const [actions] = useState<readonly ItemAction[]>(() => {
    const save = async ({ slug, name }: MenuItem) => {
      if (isSaved(slug)) {
        latest.current.bookmarks.removeBookmark(slug);
        appShell()?.say(`Took ${name} off Saved`);
        return;
      }
      /* What Saved shows offline: the recipe's name, photo and tags. */
      const recipe = await latest.current.client
        .fetchQuery(recipesCorpusQuery)
        .then((all) => all.find((one) => one.slug === slug))
        .catch(() => undefined);
      if (!recipe) {
        appShell()?.say(`Couldn’t save ${name}. Open it and save it there.`);
        return;
      }
      latest.current.bookmarks.toggleBookmark(recipe);
      appShell()?.say(`Saved ${name}`, { url: "/bookmarks", label: "Open" });
    };
    return [
      {
        id: "cook",
        label: ({ slug }) => {
          if (isCooking(slug)) return "Carry on cooking";
          const known = latest.current.client
            .getQueryData(recipesCorpusQuery.queryKey)
            ?.find((one) => one.slug === slug);
          return known?.tags?.includes("drink")
            ? "Open bar view"
            : "Start cooking";
        },
        icon: CookingPotIcon,
        kinds: ["recipe"],
        run: (item) => latest.current.router.push(cookFromLink(item)),
      },
      {
        id: "save",
        label: ({ slug }) => (isSaved(slug) ? "Take off Saved" : "Save"),
        icon: BookmarkIcon,
        kinds: ["recipe"],
        run: (item) => void save(item),
      },
    ];
  });
  useRegisterItemActions(actions);
  return null;
}
