"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { ListPlusIcon, ShoppingCartIcon } from "lucide-react";
import {
  addRecipeToGroup,
  groupChoicesFor,
} from "recipe-editor/controller/actions/groups";
import {
  addToShoppingList,
  loadShoppingLists,
} from "recipe-editor/controller/actions/shopping";
import {
  MENU_ROW,
  useRegisterItemActions,
  type ItemAction,
  type MenuItem,
} from "recipe-website-common/components/AppShell/itemActions";
import { GroupChoiceList } from "recipe-website-common/components/GroupPicker";
import type { GroupChoice } from "recipe-website-common/util/groupChoices";
import { appState } from "recipe-website-common/state/appState";
import { openingScale, recipeScale } from "recipe-website-common/state/kinds";
import { formatScale, parseScale } from "recipe-website-common/util/scale";
import { isActionError } from "recipe-website-common/util/shoppingActionResult";
import { addAndSay } from "recipe-website-common/util/shoppingAddAndSay";
import {
  listSummaryText,
  MAIN_SHOPPING_LIST,
  readCurrentShoppingList,
  shoppingListHref,
  type ShoppingListSummary,
} from "recipe-website-common/util/shoppingLists";
import { useOffline } from "./offlineState";
import { appShell } from "./shellInstance";

const UNREACHED =
  "Couldn't reach the editor. Check the connection and try again.";

/**
 * What a row opens in the menu's place. It takes the focus: the row pressed
 * is gone. Not a field in it, as a phone's keyboard would cover the rest.
 */
function Panel({
  ref,
  waiting,
  error,
  children,
  onLink,
}: {
  ref: Ref<HTMLDivElement>;
  /** Said until there is something to show. */
  waiting?: string;
  error?: string;
  children?: ReactNode;
  /** A link in it was followed. */
  onLink?: () => void;
}) {
  return (
    <div
      ref={ref}
      tabIndex={-1}
      className="flex min-h-0 flex-col gap-1 outline-none"
      onClick={(event) => {
        if ((event.target as Element).closest("a")) onLink?.();
      }}
    >
      {children}
      {waiting ? (
        <p role="status" className="px-2 py-2 text-sm text-muted-foreground">
          {waiting}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="px-2 py-1 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The recipe page's Group picker, for a recipe that isn't open. */
function AddToGroup({ item, done }: { item: MenuItem; done: () => void }) {
  const offline = useOffline();
  const [groups, setGroups] = useState<readonly GroupChoice[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const { slug } = item;

  useEffect(() => box.current?.focus(), []);
  useEffect(() => {
    if (offline) return;
    let gone = false;
    groupChoicesFor(slug)
      .catch(() => ({ error: UNREACHED }))
      .then((answer) => {
        if (gone) return;
        if ("error" in answer) setError(answer.error);
        else setGroups(answer.groups);
      });
    return () => {
      gone = true;
    };
  }, [slug, offline]);
  useEffect(() => {
    if (groups && document.activeElement === box.current) list.current?.focus();
  }, [groups]);

  const pick = async (group: GroupChoice) => {
    setBusy(true);
    setError("");
    const answer = await addRecipeToGroup(group.slug, slug).catch(() => ({
      error: UNREACHED,
    }));
    setBusy(false);
    if ("error" in answer) {
      setError(answer.error);
      return;
    }
    done();
    appShell()?.say(`Added to ${answer.name}`, {
      url: `/group/${answer.slug}`,
      label: "Open",
    });
  };

  return (
    <Panel
      ref={box}
      onLink={done}
      waiting={
        offline
          ? "Offline: adding to a plan or group needs the editor."
          : groups || error
            ? undefined
            : "Loading your plans and groups…"
      }
      error={offline ? undefined : error}
    >
      {groups && !offline ? (
        <GroupChoiceList
          ref={list}
          groups={groups}
          pick={pick}
          already={(group) => group.hasRecipe}
          busy={busy}
          newHref={`/group/new?recipe=${encodeURIComponent(slug)}`}
          heading="Add to a plan or group"
          testId="link-menu-group"
        />
      ) : null}
    </Panel>
  );
}

/** The scale the recipe's page would open at (`docs/app-state.md`). */
function scaleOf({ slug, url }: MenuItem) {
  const param = new URL(url).searchParams.get("scale");
  const link = param !== null && parseScale(param) ? param.trim() : null;
  return parseScale(openingScale(appState().get(recipeScale, slug), link));
}

/**
 * The recipe page's "Add to list", at the scale that page would open at: at
 * once with one list, else on the list picked, the one used last first.
 */
function AddToShopping({ item, done }: { item: MenuItem; done: () => void }) {
  const offline = useOffline();
  const [lists, setLists] = useState<readonly ShoppingListSummary[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  /* The one list was added to unasked: never twice, however this renders. */
  const added = useRef(false);

  const add = useCallback(
    async ({ id, name }: ShoppingListSummary) => {
      setBusy(true);
      setError("");
      const scale = scaleOf(item);
      const answer = await addAndSay(
        addToShoppingList,
        {
          recipe: item.slug,
          ...(scale ? { scale: scale.toFraction() } : {}),
        },
        { list: id, name },
      );
      setBusy(false);
      if (!answer.ok) {
        setError(answer.message);
        return;
      }
      done();
      const at =
        scale && scale.valueOf() !== 1 ? ` At ${formatScale(scale)}.` : "";
      appShell()?.say(answer.message + at, {
        url: id === MAIN_SHOPPING_LIST ? "/shopping" : shoppingListHref(id),
        label: "Open",
      });
    },
    [item, done],
  );

  useEffect(() => box.current?.focus(), []);
  useEffect(() => {
    if (offline) return;
    let gone = false;
    loadShoppingLists()
      .catch(() => ({ error: UNREACHED, code: "unreached" }))
      .then((answer) => {
        if (gone) return;
        if (isActionError(answer)) {
          setError(answer.error);
          return;
        }
        const last = readCurrentShoppingList();
        const known = [
          ...answer.lists.filter((one) => one.id === last),
          ...answer.lists.filter((one) => one.id !== last),
        ];
        setLists(known);
        if (known.length === 1 && !added.current) {
          added.current = true;
          void add(known[0]);
        }
      });
    return () => {
      gone = true;
    };
  }, [offline, add]);

  const several = lists && lists.length > 1;
  return (
    <Panel
      ref={box}
      waiting={
        offline
          ? "Offline: adding to the shopping list needs the editor."
          : error || (several && !busy)
            ? undefined
            : "Adding to the shopping list…"
      }
      error={offline ? undefined : error}
    >
      {several && !offline ? (
        <>
          <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">
            Add to which list?
          </p>
          <ul className="flex min-h-0 flex-col overflow-y-auto">
            {lists.map((one) => (
              <li key={one.id}>
                <button
                  type="button"
                  className={MENU_ROW}
                  data-testid="link-menu-shopping-row"
                  disabled={busy}
                  onClick={() => void add(one)}
                >
                  {listSummaryText(one)}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Panel>
  );
}

const ACTIONS: readonly ItemAction[] = [
  {
    id: "add-to-group",
    label: "Add to a plan or group…",
    icon: ListPlusIcon,
    kinds: ["recipe"],
    panel: AddToGroup,
  },
  {
    id: "add-to-shopping",
    label: "Add to shopping list",
    icon: ShoppingCartIcon,
    kinds: ["recipe"],
    panel: AddToShopping,
  },
];

/**
 * 70i: what a signed-in owner can do from the app's own menu on a link, more
 * than a reader can (`AppShell/itemActions.ts`). The layout mounts it for an
 * owner only; the actions check the session themselves.
 */
export function OwnerItemActions() {
  useRegisterItemActions(ACTIONS);
  return null;
}
