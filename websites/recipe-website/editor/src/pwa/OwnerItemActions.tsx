"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import {
  ListPlusIcon,
  PencilIcon,
  Share2Icon,
  ShoppingCartIcon,
  StarIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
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
import {
  isKept,
  useAwayAdds,
} from "recipe-website-common/context/AwayAddsContext";
import { appState } from "recipe-website-common/state/appState";
import { openingScale, recipeScale } from "recipe-website-common/state/kinds";
import { formatScale, parseScale } from "recipe-website-common/util/scale";
import { isActionError } from "recipe-website-common/util/shoppingActionResult";
import { addAndSay } from "recipe-website-common/util/shoppingAddAndSay";
import {
  listSummaryText,
  MAIN_SHOPPING_LIST,
  MAIN_SHOPPING_LIST_NAME,
  readCurrentShoppingList,
  shoppingListHref,
  type ShoppingListSummary,
} from "recipe-website-common/util/shoppingLists";
import { groupChoicesFrom } from "../away/groupChoices";
import { readKeptLibrary } from "../away/library";
import { useOffline } from "./offlineState";
import { ShareRecipe } from "./ShareRecipe";
import { appShell } from "./shellInstance";

/** The list there always is. */
const MAIN: ShoppingListSummary = {
  id: MAIN_SHOPPING_LIST,
  name: MAIN_SHOPPING_LIST_NAME,
  main: true,
  items: 0,
  left: 0,
};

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

/** The plans there are, by the editor or by this device's copy. */
async function choicesFor(
  recipe: string,
  offline: boolean,
): Promise<{ groups: readonly GroupChoice[] } | { error: string }> {
  if (!offline) {
    const answer = await groupChoicesFor(recipe).catch(() => undefined);
    if (answer) return answer;
  }
  const kept = await readKeptLibrary();
  return kept
    ? { groups: groupChoicesFrom(kept.library, recipe) }
    : { error: UNREACHED };
}

/** The recipe page's plan picker, for a recipe that isn't open. */
function AddToGroup({ item, done }: { item: MenuItem; done: () => void }) {
  const offline = useOffline();
  const adds = useAwayAdds();
  const [groups, setGroups] = useState<readonly GroupChoice[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const { slug } = item;

  useEffect(() => box.current?.focus(), []);
  useEffect(() => {
    let gone = false;
    void choicesFor(slug, offline).then((answer) => {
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

  const pick = async (group: GroupChoice, again = false) => {
    setBusy(true);
    setError("");
    const add = () => addRecipeToGroup(group.slug, slug);
    const change = {
      kind: "plan" as const,
      group: group.slug,
      groupName: group.name,
      recipe: slug,
      name: item.name,
    };
    /* Another batch is never kept for later: sent twice, it would be two. */
    const answer = await (
      adds && !again ? adds.through(change, add) : add()
    ).catch(() => ({ error: UNREACHED }));
    setBusy(false);
    if ("error" in answer) {
      setError(answer.error);
      return;
    }
    done();
    const [said, at] = isKept(answer)
      ? [answer.kept, group.slug]
      : [
          `Added ${again ? "another batch " : ""}to ${answer.name}`,
          answer.slug,
        ];
    appShell()?.say(said, { url: `/group/${at}`, label: "Open" });
  };

  return (
    <Panel
      ref={box}
      onLink={done}
      waiting={groups || error ? undefined : "Loading your plans…"}
      error={error}
    >
      {groups ? (
        <GroupChoiceList
          ref={list}
          groups={groups}
          pick={(group) => void pick(group)}
          already={(group) => group.hasRecipe}
          again={offline ? undefined : (group) => void pick(group, true)}
          busy={busy}
          newHref={
            offline
              ? undefined
              : `/group/new?recipe=${encodeURIComponent(slug)}`
          }
          heading="Add to a plan"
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
  const adds = useAwayAdds();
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
        { adds, name: item.name },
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
    [item, done, adds],
  );

  useEffect(() => box.current?.focus(), []);
  useEffect(() => {
    let gone = false;
    /* This device knows no list but the main one. */
    (offline
      ? Promise.resolve({ lists: [MAIN] })
      : loadShoppingLists().catch(() => ({ lists: [MAIN] }))
    ).then((answer) => {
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
        error || (several && !busy) ? undefined : "Adding to the shopping list…"
      }
      error={error}
    >
      {several ? (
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

const NONE: readonly ItemAction[] = [];
const ACTIONS: readonly ItemAction[] = [
  {
    id: "add-to-group",
    label: "Add to a plan…",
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
  {
    id: "share-recipe",
    label: "Share…",
    icon: Share2Icon,
    kinds: ["recipe"],
    sends: true,
    panel: ShareRecipe,
  },
];

/**
 * 70i: what a signed-in owner can do from the app's own menu on a link, more
 * than a reader can (`AppShell/itemActions.ts`). The layout mounts it for an
 * owner only; the actions check the session themselves.
 */
export function OwnerItemActions() {
  const offline = useOffline();
  const router = useRouter();
  const latest = useRef(router);
  useEffect(() => {
    latest.current = router;
  });
  /* The forms the recipe's page opens. They need the editor. */
  const [forms] = useState<readonly ItemAction[]>(() => [
    {
      id: "edit",
      label: "Edit",
      icon: PencilIcon,
      kinds: ["recipe"],
      run: ({ slug }) =>
        latest.current.push(`/recipe/${encodeURIComponent(slug)}/edit`),
    },
    {
      id: "feature",
      label: "Feature on the homepage",
      icon: StarIcon,
      kinds: ["recipe"],
      run: ({ slug }) =>
        latest.current.push(
          `/featured-recipe/new?recipe=${encodeURIComponent(slug)}`,
        ),
    },
  ]);
  useRegisterItemActions(ACTIONS);
  useRegisterItemActions(offline ? NONE : forms);
  return null;
}
