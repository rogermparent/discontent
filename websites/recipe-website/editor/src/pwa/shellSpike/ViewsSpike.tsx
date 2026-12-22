"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  loadSpikeView,
  renderSpikeView,
  type SpikeViewData,
} from "./viewActions";

/**
 * 70a item (e3, with e2's server function as one view's renderer): N views
 * in one app, `/test-shell/views` (TEST_MODE only).
 *
 * Each view's route is shell state, not the address bar. A view's page
 * takes its route from `ViewContext`, never from `usePathname` or
 * `useParams`, and its links move only that view. The focused view's
 * route is mirrored to the address bar with `history.replaceState`, which
 * Next documents (its router follows the URL; nothing is fetched or
 * re-rendered).
 */

type ViewMode = "data" | "server";
type SpikeView = { id: string; route: string; mode: ViewMode };

type ViewApi = {
  id: string;
  route: string;
  navigate: (route: string) => void;
};

const ViewContext = createContext<ViewApi | null>(null);

/*
 * The shell's store that views share (70g's "views talk to each other"):
 * a draft per view (the unsaved form state 70d autosaves, here a field)
 * and a basket per view (a plan or list another view adds to). Any view
 * reads any other's, live, with no save and no navigation.
 */
type Shared = {
  drafts: Record<string, string>;
  baskets: Record<string, string[]>;
};
let shared: Shared = { drafts: {}, baskets: {} };
const sharedListeners = new Set<() => void>();
function setShared(change: (s: Shared) => Shared) {
  shared = change(shared);
  for (const listener of sharedListeners) listener();
}
function useShared(): Shared {
  return useSyncExternalStore(
    (listener) => {
      sharedListeners.add(listener);
      return () => {
        sharedListeners.delete(listener);
      };
    },
    () => shared,
    () => shared,
  );
}
/** One view adds to another's basket: the target, not the window, moves. */
export function sendToView(target: string, item: string) {
  setShared((s) => ({
    ...s,
    baskets: { ...s.baskets, [target]: [...(s.baskets[target] ?? []), item] },
  }));
}

/** A link inside a view: moves that view, not the window. */
export function ViewLink({
  route,
  children,
}: {
  route: string;
  children: ReactNode;
}) {
  const view = useContext(ViewContext);
  return (
    <a
      href={route}
      data-testid={`view-link-${route.split("/").pop()}`}
      onClick={(event) => {
        if (!view || event.button !== 0) return;
        if (event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        view.navigate(route);
      }}
    >
      {children}
    </a>
  );
}

/** e3: the page as data plus a client view that reads its route from context. */
function DataViewBody() {
  const view = useContext(ViewContext)!;
  const [data, setData] = useState<SpikeViewData | null>(null);
  useEffect(() => {
    let live = true;
    void loadSpikeView(view.route).then((loaded) => {
      if (live) setData(loaded);
    });
    return () => {
      live = false;
    };
  }, [view.route]);
  if (!data) return <p>Loading {view.route}…</p>;
  return (
    <div data-testid="data-view">
      <h2 className="font-semibold">{data.title}</h2>
      <ul className="flex gap-2">
        {data.links.map((link) => (
          <li key={link.route}>
            <ViewLink route={link.route}>{link.label}</ViewLink>
          </li>
        ))}
      </ul>
      {view.id !== "v2" ? (
        <button
          type="button"
          data-testid={`send-${view.id}`}
          onClick={() => sendToView("v2", data.title)}
        >
          Add “{data.title}” to v2
        </button>
      ) : null}
    </div>
  );
}

/** What other views put here, and a live preview of v1's unsaved draft. */
function SharedPanel() {
  const view = useContext(ViewContext)!;
  const { drafts, baskets } = useShared();
  if (view.id !== "v2") return null;
  return (
    <div data-testid="shared-panel">
      <p>
        Live preview of v1’s draft:{" "}
        <span data-testid="draft-preview">{drafts.v1 ?? ""}</span>
      </p>
      <ul data-testid="basket">
        {(baskets.v2 ?? []).map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/** e2 by a public API: the route's element from a server function. */
function ServerViewBody() {
  const view = useContext(ViewContext)!;
  const [element, setElement] = useState<ReactNode>(null);
  useEffect(() => {
    let live = true;
    void renderSpikeView(view.route).then((rendered) => {
      if (live) setElement(rendered);
    });
    return () => {
      live = false;
    };
  }, [view.route]);
  return <>{element ?? <p>Rendering {view.route}…</p>}</>;
}

/** What a page reading the window's URL would see inside a view. */
function WindowPathname() {
  return <code data-testid="window-pathname">{usePathname()}</code>;
}

function mirror(route: string, base: string) {
  /* `null`, not `history.state`: Next's patched replaceState passes a
   * state carrying its own `__NA` straight through without telling the
   * router; any other state is merged with its tree and followed. */
  window.history.replaceState(null, "", underBase(route, base));
}

/** The address a view's route is mirrored to: `base` is the shell's own. */
function underBase(route: string, base: string) {
  return route.replace("/test-shell", base);
}

const START: SpikeView[] = [
  { id: "v1", route: "/test-shell/a", mode: "data" },
  { id: "v2", route: "/test-shell/b", mode: "data" },
  { id: "v3", route: "/test-shell/c", mode: "server" },
];

export function ViewsSpike({ base = "/test-shell" }: { base?: string }) {
  const [views, setViews] = useState<SpikeView[]>(START);
  const [focused, setFocused] = useState("v1");
  /* Item (c)'s router traps (vercel/next.js#103384, #103461): what Next's
   * refresh does after the shell wrote the URL itself. */
  const router = useRouter();

  const focus = (id: string) => {
    setFocused(id);
    const view = views.find((v) => v.id === id);
    if (view) mirror(view.route, base);
  };
  const navigate = (id: string, route: string) => {
    setViews((all) => all.map((v) => (v.id === id ? { ...v, route } : v)));
    setFocused(id);
    mirror(route, base);
  };

  return (
    <main className="p-4" data-testid="views-spike">
      <h1 className="text-xl font-semibold">Shell spike: views</h1>
      <div className="my-2 flex gap-2">
        <button
          type="button"
          data-testid="add-view"
          onClick={() =>
            setViews((all) => [
              ...all,
              {
                id: `v${all.length + 1}`,
                route: "/test-shell/d",
                mode: "data",
              },
            ])
          }
        >
          Add a view
        </button>
        <button
          type="button"
          data-testid="router-refresh"
          onClick={() => router.refresh()}
        >
          router.refresh()
        </button>
        <button
          type="button"
          data-testid="push-a"
          onClick={() =>
            history.pushState(null, "", underBase("/test-shell/a", base))
          }
        >
          pushState {base}/a
        </button>
      </div>
      <div
        className="grid gap-3"
        style={{
          gridTemplateColumns: `repeat(${views.length}, minmax(0, 1fr))`,
        }}
      >
        {views.map((view) => (
          <ViewContext.Provider
            key={view.id}
            value={{
              id: view.id,
              route: view.route,
              navigate: (route) => navigate(view.id, route),
            }}
          >
            <section
              data-testid={`view-${view.id}`}
              data-route={view.route}
              aria-current={view.id === focused ? "true" : undefined}
              className="rounded border p-2"
              onFocusCapture={() => focus(view.id)}
            >
              <button
                type="button"
                data-testid={`focus-${view.id}`}
                onClick={() => focus(view.id)}
              >
                {view.route} ({view.mode})
              </button>
              {/* The view's own state: kept while other views move. */}
              <input
                data-testid={`note-${view.id}`}
                className="block border px-1"
                aria-label={`Note in ${view.id}`}
                onInput={(event) => {
                  const value = event.currentTarget.value;
                  setShared((s) => ({
                    ...s,
                    drafts: { ...s.drafts, [view.id]: value },
                  }));
                }}
              />
              <SharedPanel />
              {view.mode === "data" ? (
                <DataViewBody key={view.route} />
              ) : (
                <ServerViewBody key={view.route} />
              )}
              <p className="text-xs">
                usePathname here: <WindowPathname />
              </p>
            </section>
          </ViewContext.Provider>
        ))}
      </div>
    </main>
  );
}
