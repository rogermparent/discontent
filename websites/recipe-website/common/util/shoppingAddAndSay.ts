import {
  isActionError,
  type ShoppingActionResult,
  type ShoppingAddAnswer,
} from "./shoppingActionResult";
import {
  MAIN_SHOPPING_LIST,
  saveCurrentShoppingList,
  type ShoppingListSummary,
} from "./shoppingLists";
import { tellShoppingAdded } from "./shoppingLeft";
import { isKept, type AwayAdds } from "../context/AwayAddsContext";
import type { ListAdd } from "./awayChanges";

/*
 * An add to a shopping list and the line that says what it did, apart from
 * the buttons (`ShoppingPage/AddToShopping.tsx`): the installed app's menu
 * on a recipe adds without them (70i).
 */

/**
 * 50d: an add names its list first (`addToShoppingList(list, input)`), so
 * the recipe and plan pages send the one the reader picked. `change` is the
 * device's id for this add (`AwayAdds`): the same one twice adds once.
 */
export type AddToList = (
  list: string,
  input: unknown,
  change?: string,
) => Promise<ShoppingActionResult<ShoppingAddAnswer>>;

/** 50d: "New list…" in the picker: make a blank list, then add to it. */
export type CreateList = (input: {
  name: string;
}) => Promise<ShoppingActionResult<{ list: ShoppingListSummary }>>;

/**
 * Add to the chosen list — making it first when it is "New list…" — and
 * say what happened. The list added to becomes the current one (Dd8). With
 * `keep`, an add the editor isn't there for is kept on this device under
 * `name`, and goes when it is back.
 */
export async function addAndSay(
  add: AddToList,
  input: Record<string, unknown>,
  target: { list: string; name: string } | { create: CreateList; name: string },
  keep?: { adds: AwayAdds | undefined; name: string },
): Promise<{
  message: string;
  list: string;
  ok?: true;
  created?: true;
  kept?: true;
}> {
  let list: string;
  let name = target.name;
  try {
    if ("create" in target) {
      const made = await target.create({ name: target.name });
      if (isActionError(made)) {
        return { message: made.error, list: MAIN_SHOPPING_LIST };
      }
      list = made.list.id;
      name = made.list.name;
    } else {
      list = target.list;
    }
  } catch {
    return {
      message:
        "Couldn't reach the editor — check the connection and try again.",
      list: MAIN_SHOPPING_LIST,
    };
  }
  /* Review 6: a list made here shows in the picker even if the add fails. */
  const made = "create" in target ? { created: true as const } : {};
  let result: Awaited<ReturnType<AddToList>>;
  try {
    const answer = keep?.adds
      ? await keep.adds.through(
          {
            kind: "list",
            ...(input as Pick<ListAdd, "recipe" | "group" | "items" | "scale">),
            list,
            listName: name,
            name: keep.name,
          },
          (change) => add(list, input, change),
        )
      : await add(list, input);
    if (isKept(answer)) {
      saveCurrentShoppingList(list);
      return { message: answer.kept, list, ok: true, kept: true, ...made };
    }
    result = answer;
  } catch {
    return {
      message:
        "Couldn't reach the editor — check the connection and try again.",
      list,
      ...made,
    };
  }
  if (isActionError(result)) {
    return { message: result.error, list, ...made };
  }
  saveCurrentShoppingList(list);
  tellShoppingAdded();
  const n = result.added.length;
  const where =
    list === MAIN_SHOPPING_LIST ? "the shopping list" : JSON.stringify(name);
  const added = `${n} ${n === 1 ? "item" : "items"} added to ${where}.`;
  return {
    message: result.warnings?.length
      ? `${added} ${result.warnings.join(" ")}`
      : added,
    list,
    ok: true,
    ...made,
  };
}
