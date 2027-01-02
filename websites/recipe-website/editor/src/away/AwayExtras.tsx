"use client";

import { useMemo, type ReactNode } from "react";
import { addRecipeToGroup } from "recipe-editor/controller/actions/groups";
import { addToShoppingList } from "recipe-editor/controller/actions/shopping";
import { GroupPicker } from "recipe-website-common/components/GroupPicker";
import {
  LibraryPagesContext,
  useLibraryPagesExtras,
  type LibraryPagesExtras,
} from "recipe-website-common/components/LibraryPages/extras";
import {
  AddGroupToShopping,
  AddRecipeToShopping,
} from "recipe-website-common/components/ShoppingPage/AddToShopping";
import { useAwayAdds } from "recipe-website-common/context/AwayAddsContext";
import type { Library } from "recipe-website-common/library/library";
import { CookedLog, MadeItAfterCooking } from "../cooked/MadeIt";
import { PlanLog } from "../cooked/PlanLog";
import { PartyLinks } from "../drinkMenu/PartyLinks";
import { TakeWithMe } from "../taken/TakeWithMe";
import { groupChoicesFrom } from "./groupChoices";

/**
 * What the editor's pages drawn from the library can still do: add to a list
 * or a plan, and "Made it", which wait on the device until the editor is back
 * (`docs/away-changes.md`). Nothing for a guest: the lists, plans and log are
 * the owner's. A plan taken along says so (`docs/taken-plans.md`).
 */
export function AwayExtras({
  library,
  children,
}: {
  library: Library;
  children: ReactNode;
}) {
  const base = useLibraryPagesExtras();
  const owner = useAwayAdds() !== undefined;
  const extras = useMemo<LibraryPagesExtras>(() => {
    if (!owner) return base;
    return {
      ...base,
      recipeActions: (slug, name) => (
        <AddRecipeToShopping
          recipe={slug}
          recipeName={name}
          add={addToShoppingList}
        />
      ),
      /* The log itself is on the editor alone. */
      cookedLog: (slug, name) => (
        <CookedLog recipe={slug} name={name} entries={[]} />
      ),
      afterCooking: (slug, name) => (
        <MadeItAfterCooking recipe={slug} name={name} />
      ),
      pageActions: (slug, name) => (
        <GroupPicker
          recipe={slug}
          name={name}
          groups={groupChoicesFrom(library, slug)}
          add={addRecipeToGroup}
        />
      ),
      planLog: (slug, draw) => <PlanLog slug={slug} draw={draw} />,
      drinksForGuests: <PartyLinks away />,
      planTakeAway: (slug) => <TakeWithMe slug={slug} />,
      planShopping: (slug, name) => (
        <section
          aria-label="Shopping list"
          className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 text-card-foreground"
        >
          <p className="text-sm text-muted-foreground">
            Add the whole plan, sub-plans included:
          </p>
          <AddGroupToShopping
            group={slug}
            name={name}
            add={addToShoppingList}
          />
        </section>
      ),
    };
  }, [base, library, owner]);
  return (
    <LibraryPagesContext.Provider value={extras}>
      {children}
    </LibraryPagesContext.Provider>
  );
}
