"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useSyncExternalStore } from "react";
import { ShoppingCart } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { cn } from "@discontent/component-library/lib/utils";
import { isValidScale } from "../../util/scale";
import {
  MAIN_SHOPPING_LIST,
  MAIN_SHOPPING_LIST_NAME,
  readCurrentShoppingList,
  shoppingListHref,
  subscribeCurrentShoppingList,
  type ShoppingListSummary,
} from "../../util/shoppingLists";
import { useMultiplier } from "../View/Multiplier/Provider";
import { useChoices } from "../View/Choices";
import { hasVariations } from "../../util/alternatives";
import { useAwayAdds } from "../../context/AwayAddsContext";
import {
  addAndSay,
  type AddToList,
  type CreateList,
} from "../../util/shoppingAddAndSay";

export type { AddToList, CreateList };

const noSubscription = () => () => {};

/** True once React owns the page (a test waits for `data-ready`). */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}

const NEW_LIST = "__new-list__";

/**
 * 50d (Dd8): the list an add goes to — the one this browser used last (the
 * main list on the server, through hydration, or once that list is gone),
 * or the one picked here. Picking one makes it the current list.
 */
function useListChoice(lists: readonly ShoppingListSummary[] | undefined) {
  const stored = useSyncExternalStore(
    subscribeCurrentShoppingList,
    readCurrentShoppingList,
    () => MAIN_SHOPPING_LIST,
  );
  const known = lists ?? [];
  const current = known.some((list) => list.id === stored)
    ? stored
    : MAIN_SHOPPING_LIST;
  const [picked, setPicked] = useState<string>();
  const chosen =
    picked !== undefined &&
    (picked === NEW_LIST || known.some((list) => list.id === picked))
      ? picked
      : current;
  /* The current list first, then the others in the switcher's order. */
  const ordered = [
    ...known.filter((list) => list.id === current),
    ...known.filter((list) => list.id !== current),
  ];
  return { chosen, setPicked, ordered, current };
}

function listName(
  lists: readonly ShoppingListSummary[] | undefined,
  id: string,
): string {
  return (
    lists?.find((list) => list.id === id)?.name ??
    (id === MAIN_SHOPPING_LIST ? MAIN_SHOPPING_LIST_NAME : id)
  );
}

/** What an add answered, said in a line with a link to the list. */
function AddResult({ message, list }: { message?: string; list: string }) {
  if (!message) return null;
  return (
    <p className="text-sm" role="status" data-testid="shopping-add-result">
      {message}{" "}
      <Link
        href={
          list === MAIN_SHOPPING_LIST ? "/shopping" : shoppingListHref(list)
        }
        className="underline"
      >
        Open the list
      </Link>
    </p>
  );
}

/**
 * The picker (50d): with more than one list, which list an add goes to —
 * the current list first, then the others, and "New list…" with a name.
 */
function ListPicker({
  ordered,
  chosen,
  pick,
  newName,
  setNewName,
  canCreate,
  touch = false,
}: {
  ordered: ShoppingListSummary[];
  chosen: string;
  pick(id: string): void;
  newName: string;
  setNewName(name: string): void;
  canCreate: boolean;
  touch?: boolean;
}) {
  const id = useId();
  const nameId = useId();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="text-sm text-muted-foreground">
        To
      </label>
      <select
        id={id}
        className={cn(
          "min-w-0 max-w-[14rem] rounded-md border border-input bg-background px-2 text-sm",
          touch ? "h-11" : "h-9",
        )}
        value={chosen}
        onChange={(event) => pick(event.target.value)}
        data-testid="shopping-add-list"
      >
        {ordered.map((list) => (
          <option key={list.id} value={list.id}>
            {list.name}
          </option>
        ))}
        {canCreate && <option value={NEW_LIST}>New list…</option>}
      </select>
      {chosen === NEW_LIST && (
        <>
          <label htmlFor={nameId} className="sr-only">
            New list&rsquo;s name
          </label>
          <Input
            id={nameId}
            value={newName}
            maxLength={80}
            placeholder="New list's name"
            className={cn("w-44", touch ? "h-11" : "h-9")}
            onChange={(event) => setNewName(event.target.value)}
          />
        </>
      )}
    </div>
  );
}

/** The add's target from the picker's state, or a reason it can't go. */
function targetOf(
  chosen: string,
  newName: string,
  lists: readonly ShoppingListSummary[] | undefined,
  create: CreateList | undefined,
):
  | { list: string; name: string }
  | { create: CreateList; name: string }
  | undefined {
  if (chosen !== NEW_LIST)
    return { list: chosen, name: listName(lists, chosen) };
  const name = newName.trim();
  return name && create ? { create, name } : undefined;
}

/**
 * The group page's "Add to shopping list" (35d): the whole plan, nested plans
 * included, with an optional ×scale for the lot. 50d: onto the current list,
 * or — with more than one — the one picked.
 */
export function AddGroupToShopping({
  group,
  name,
  add,
  lists,
  createList,
  onAdded,
  listsLive = false,
  touch = false,
}: {
  group: string;
  /** The plan's name, for an add kept until the editor is back. */
  name?: string;
  add: AddToList;
  /** 50d: the lists not deleted (a picker shows with more than one). */
  lists?: ShoppingListSummary[];
  createList?: CreateList;
  /** Called once an add has landed. */
  onAdded?(list: string): void;
  /**
   * 66d2: `lists` follows a store of its own (the export's browser lists),
   * so a list made here shows without asking the server again.
   */
  listsLive?: boolean;
  /**
   * 66d2: 44 px controls (the reader site's phone-first pages); the
   * editor's stay as they were.
   */
  touch?: boolean;
}) {
  const router = useRouter();
  const [scale, setScale] = useState("");
  const adds = useAwayAdds();
  const [said, setSaid] = useState<{ message: string; list: string }>();
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState("");
  const { chosen, setPicked, ordered } = useListChoice(lists);
  const valid = !scale.trim() || isValidScale(scale);
  const target = targetOf(chosen, newName, lists, createList);
  const hydrated = useHydrated();
  return (
    <div className="flex flex-col gap-1">
      <form
        className="flex flex-wrap items-center gap-2"
        data-testid="add-group-to-shopping"
        data-ready={hydrated ? "true" : undefined}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!valid || !target) return;
          setBusy(true);
          try {
            const answer = await addAndSay(
              add,
              {
                group,
                ...(scale.trim() ? { scale: scale.trim() } : {}),
              },
              target,
              { adds, name: name ?? group },
            );
            setSaid(answer);
            if (answer.ok) {
              setPicked(undefined);
              setNewName("");
              if (!answer.kept) onAdded?.(answer.list);
            }
            /* A list made here joins the picker (the server reads them). */
            if (answer.created && !listsLive) router.refresh();
          } finally {
            setBusy(false);
          }
        }}
      >
        <span aria-hidden className="text-sm">
          ×
        </span>
        <Input
          aria-label="Scale the plan"
          value={scale}
          placeholder="1"
          inputMode="decimal"
          className={cn("w-16", touch ? "h-11" : "h-9")}
          aria-invalid={!valid}
          onChange={(event) => setScale(event.target.value)}
        />
        <Button
          type="submit"
          size="sm"
          className={touch ? "min-h-11" : undefined}
          disabled={busy || !valid || !target}
        >
          <ShoppingCart aria-hidden className="size-4" />
          Add to shopping list
        </Button>
        {lists && lists.length > 1 && (
          <ListPicker
            ordered={ordered}
            chosen={chosen}
            pick={setPicked}
            newName={newName}
            setNewName={setNewName}
            canCreate={Boolean(createList) && !adds?.away}
            touch={touch}
          />
        )}
      </form>
      <AddResult
        message={said?.message}
        list={said?.list ?? MAIN_SHOPPING_LIST}
      />
    </div>
  );
}

/**
 * A recipe's "Add to list" (35d), in the Ingredients header: at the scale the
 * reader has set, since it renders inside the recipe's `MultiplierProvider`.
 * 50d: onto the current list, or — with more than one — the one picked.
 */
export function AddRecipeToShopping({
  recipe,
  recipeName,
  add,
  lists,
  createList,
  listsLive = false,
  touch = false,
}: {
  recipe: string;
  /** The recipe's name, for an add kept until the editor is back. */
  recipeName?: string;
  add: AddToList;
  /** 50d: the lists not deleted (a picker shows with more than one). */
  lists?: ShoppingListSummary[];
  createList?: CreateList;
  /**
   * 66d2: `lists` follows a store of its own (the export's browser lists),
   * so a list made here shows without asking the server again.
   */
  listsLive?: boolean;
  /**
   * 66d2: 44 px controls (the reader site's phone-first pages); the
   * editor's stay as they were.
   */
  touch?: boolean;
}) {
  const [{ multiplier }] = useMultiplier();
  /* 45e: the reader's pick among the recipe's alternatives goes with it. */
  const choices = useChoices();
  /* 65k: a picked side of an "X or Y" line too; none picked, none sent. */
  const pathPicks =
    choices && hasVariations(choices.choices) ? choices.path.picks : undefined;
  const picks =
    pathPicks && Object.keys(pathPicks).length > 0 ? pathPicks : undefined;
  /* 65k2: a plan row's fill-ins, when the page came from the plan. */
  const fills =
    choices && Object.keys(choices.fills).length > 0
      ? choices.fills
      : undefined;
  /* A zero or negative scale (typed into the scaler) adds nothing: say so. */
  const invalid = multiplier !== undefined && !(multiplier.valueOf() > 0);
  const scale = multiplier && !invalid ? multiplier.toFraction() : undefined;
  return (
    <AddRecipeToList
      recipe={recipe}
      {...(recipeName ? { recipeName } : {})}
      add={add}
      {...(lists ? { lists } : {})}
      {...(createList ? { createList } : {})}
      {...(scale ? { scale } : {})}
      {...(picks ? { picks } : {})}
      {...(fills ? { fills } : {})}
      invalid={invalid}
      listsLive={listsLive}
      touch={touch}
    />
  );
}

/**
 * One recipe onto a shopping list — 50d's picker with more than one list —
 * at the scale given: the recipe page's button above, and 51d's curator
 * cards ("Add to shopping list", outside any `MultiplierProvider`).
 */
export function AddRecipeToList({
  recipe,
  name,
  recipeName = name,
  add,
  lists,
  createList,
  scale,
  picks,
  fills,
  invalid = false,
  label,
  listsLive = false,
  touch = false,
}: {
  recipe: string;
  /** The recipe's name: the button's accessible name says it, in a list of them. */
  name?: string;
  /** The name an add kept until the editor is back goes by; `name` if none. */
  recipeName?: string;
  add: AddToList;
  lists?: ShoppingListSummary[];
  createList?: CreateList;
  scale?: string;
  /** 45e: the reader's picks among the recipe's alternatives. */
  picks?: unknown;
  /** 65k2: the page's fill-ins, from a plan's link. */
  fills?: Record<string, string>;
  /** A scale the reader typed that adds nothing (zero or below). */
  invalid?: boolean;
  /** The button's words ("Add to list", or "Add ×2 to list", by default). */
  label?: string;
  /**
   * 66d2: `lists` follows a store of its own (the export's browser lists),
   * so a list made here shows without asking the server again.
   */
  listsLive?: boolean;
  /**
   * 66d2: 44 px controls (the reader site's phone-first pages); the
   * editor's stay as they were.
   */
  touch?: boolean;
}) {
  const router = useRouter();
  const adds = useAwayAdds();
  const [said, setSaid] = useState<{ message: string; list: string }>();
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState("");
  const { chosen, setPicked, ordered } = useListChoice(lists);
  const target = targetOf(chosen, newName, lists, createList);
  const words =
    label ?? (scale && scale !== "1" ? `Add ×${scale} to list` : "Add to list");
  return (
    <div className="flex flex-col gap-1 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className={cn("self-start", touch && "min-h-11")}
          disabled={busy || invalid || !target}
          {...(name ? { "aria-label": `${words}: ${name}` } : {})}
          onClick={async () => {
            if (!target) return;
            setBusy(true);
            try {
              const answer = await addAndSay(
                add,
                {
                  recipe,
                  ...(scale ? { scale } : {}),
                  ...(picks ? { picks } : {}),
                  ...(fills ? { fills } : {}),
                },
                target,
                { adds, name: recipeName ?? recipe },
              );
              setSaid(answer);
              if (answer.ok) {
                setPicked(undefined);
                setNewName("");
              }
              if (answer.created && !listsLive) router.refresh();
            } finally {
              setBusy(false);
            }
          }}
        >
          <ShoppingCart aria-hidden className="size-4" />
          {words}
        </Button>
        {lists && lists.length > 1 && (
          <ListPicker
            ordered={ordered}
            chosen={chosen}
            pick={setPicked}
            newName={newName}
            setNewName={setNewName}
            canCreate={Boolean(createList) && !adds?.away}
            touch={touch}
          />
        )}
      </div>
      {invalid && (
        <p className="text-xs text-destructive" role="status">
          Set a scale above 0 to add this recipe.
        </p>
      )}
      <AddResult
        message={said?.message}
        list={said?.list ?? MAIN_SHOPPING_LIST}
      />
    </div>
  );
}

/**
 * Lines worked out on a page ("3 bottles gin") onto a shopping list: the
 * party page's button. An add of its own, so the recipe's keeps its scale.
 */
export function AddLinesToList({
  items,
  label,
  name,
  add,
  lists,
  createList,
  onAdded,
}: {
  items: string[];
  label: string;
  /** What they are for, for an add kept until the editor is back. */
  name: string;
  add: AddToList;
  lists?: ShoppingListSummary[];
  createList?: CreateList;
  /** Called once an add has landed. */
  onAdded?(): void;
}) {
  const router = useRouter();
  const adds = useAwayAdds();
  const [said, setSaid] = useState<{ message: string; list: string }>();
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState("");
  const { chosen, setPicked, ordered } = useListChoice(lists);
  const target = targetOf(chosen, newName, lists, createList);
  const send = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const answer = await addAndSay(add, { items }, target, {
        adds,
        name,
      });
      setSaid(answer);
      if (answer.ok) {
        setPicked(undefined);
        setNewName("");
        onAdded?.();
      }
      if (answer.created) router.refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          className="min-h-11"
          disabled={busy || !target || items.length === 0}
          onClick={send}
        >
          <ShoppingCart aria-hidden className="size-4" />
          {label}
        </Button>
        {lists && lists.length > 1 && (
          <ListPicker
            ordered={ordered}
            chosen={chosen}
            pick={setPicked}
            newName={newName}
            setNewName={setNewName}
            canCreate={Boolean(createList) && !adds?.away}
            touch
          />
        )}
      </div>
      <AddResult
        message={said?.message}
        list={said?.list ?? MAIN_SHOPPING_LIST}
      />
    </div>
  );
}

/**
 * A plan just saved in the curator, onto a shopping list with one tap: the
 * whole plan, each dish at its own scale. Once it is on (`onList` says it was
 * already, by the list's name) the button is gone, since a second add would
 * put every line on twice.
 */
export function AddPlanToList({
  plan,
  name,
  onList,
  add,
  lists,
  createList,
}: {
  plan: string;
  name: string;
  onList?: string;
  add: AddToList;
  lists?: ShoppingListSummary[];
  createList?: CreateList;
}) {
  const router = useRouter();
  const adds = useAwayAdds();
  const [said, setSaid] = useState<{
    message: string;
    list: string;
    ok?: true;
  }>();
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState("");
  const { chosen, setPicked, ordered } = useListChoice(lists);
  const target = targetOf(chosen, newName, lists, createList);
  if (onList && !said) {
    return (
      <p className="text-sm" data-testid="plan-on-list">
        Its ingredients are on{" "}
        {onList === MAIN_SHOPPING_LIST_NAME
          ? "your shopping list"
          : `“${onList}”`}
        .{" "}
        <Link href="/shopping" className="underline">
          Open the list
        </Link>
      </p>
    );
  }
  const send = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const answer = await addAndSay(add, { group: plan }, target, {
        adds,
        name,
      });
      setSaid(answer);
      if (answer.created) router.refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2" data-testid="add-plan-to-list">
      {!said?.ok && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            disabled={busy || !target}
            onClick={() => void send()}
          >
            <ShoppingCart aria-hidden className="size-4" />
            {busy ? "Adding…" : "Put it on my shopping list"}
            <span className="sr-only">: {name}</span>
          </Button>
          {lists && lists.length > 1 && (
            <ListPicker
              ordered={ordered}
              chosen={chosen}
              pick={setPicked}
              newName={newName}
              setNewName={setNewName}
              canCreate={Boolean(createList) && !adds?.away}
              touch
            />
          )}
        </div>
      )}
      <AddResult
        message={said?.message}
        list={said?.list ?? MAIN_SHOPPING_LIST}
      />
    </div>
  );
}
