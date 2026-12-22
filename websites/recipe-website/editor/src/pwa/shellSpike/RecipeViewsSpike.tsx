"use client";

import { Activity, useEffect, useState, type ReactNode } from "react";
import type { Recipe } from "recipe-website-common/controller/types";
import { addRecipeToGroup } from "recipe-editor/controller/actions/groups";
import { renderRecipeView } from "./viewActions";

/**
 * 70a item (e) on the real recipe page, `/test-shell/recipe?slug=<slug>`
 * (TEST_MODE only). View 1 is the page's own server render (first paint).
 * After that, the shell is loaded and other views open from endpoints:
 *
 * - "server function": `renderRecipeView(slug)`, the page's `RecipeView`
 *   rendered on the server for the view (e2 by a public API);
 * - "JSON": `GET /api/recipe/<slug>` (exists today), rendered by a client
 *   view (e3; a stand-in, since `RecipeView` is a server component);
 * - "draft": an edited copy held in memory, rendered by the client view as
 *   you type, and by the server function only by sending it there.
 *
 * - "add to plan": a real editor action (`addRecipeToGroup`, the recipe
 *   page's Group picker's) called from the view with plain arguments, no
 *   form, as the picker does; then a "changed" message on a small bus, on
 *   which the plan view refetches `GET /api/group/<slug>`.
 *
 * Times and what got in the way are in the status JSON for the spec.
 * `serverRenderedAt` is stamped by the page's server render, so a change
 * says the window's route was rendered again.
 */

/* The view bus, in small: "this changed", for the views showing it. */
type Changed = { kind: "group"; slug: string };
const busListeners = new Set<(change: Changed) => void>();
function announce(change: Changed) {
  for (const listener of busListeners) listener(change);
}

type PlanItem = { recipe?: string };

/** A plan view: renders a group from its endpoint, refetched on the bus. */
function PlanView({ group }: { group: string }) {
  const [items, setItems] = useState<PlanItem[] | null>(null);
  const [fetches, setFetches] = useState(0);
  useEffect(() => {
    let live = true;
    const load = async () => {
      const response = await fetch(`/api/group/${encodeURIComponent(group)}`);
      const detail = (await response.json()) as {
        group: { items?: PlanItem[] };
      };
      if (!live) return;
      setItems(detail.group.items ?? []);
      setFetches((n) => n + 1);
    };
    void load();
    const listener = (change: Changed) => {
      if (change.kind === "group" && change.slug === group) void load();
    };
    busListeners.add(listener);
    return () => {
      live = false;
      busListeners.delete(listener);
    };
  }, [group]);
  return (
    <section data-testid="plan-view" className="rounded border p-2">
      <h2 className="font-semibold">Plan: {group}</h2>
      <p data-testid="plan-count">{items ? items.length : "…"}</p>
      <p data-testid="plan-fetches">{fetches}</p>
      <ul>
        {(items ?? []).map((item, i) => (
          <li key={i}>{item.recipe}</li>
        ))}
      </ul>
    </section>
  );
}

type Timing = { what: string; ms: number };

/** e3's client view, in small: renders from data, never from the URL. */
function RecipeJsonView({
  recipe,
  testId,
}: {
  recipe: Recipe;
  testId: string;
}) {
  return (
    <article data-testid={testId} className="rounded border p-2">
      <h2 className="font-semibold" data-testid={`${testId}-name`}>
        {recipe.name}
      </h2>
      <ul>
        {(recipe.ingredients ?? []).map((ingredient, i) => (
          <li key={i}>{ingredient.ingredient}</li>
        ))}
      </ul>
    </article>
  );
}

function duplicateIds(): string[] {
  const seen = new Map<string, number>();
  for (const element of document.querySelectorAll("[id]")) {
    seen.set(element.id, (seen.get(element.id) ?? 0) + 1);
  }
  return [...seen].filter(([, n]) => n > 1).map(([id]) => id);
}

export function RecipeViewsSpike({
  slug,
  first,
  group,
  serverRenderedAt,
}: {
  slug: string;
  /** The plan the "add to plan" view adds to. */
  group: string;
  serverRenderedAt: number;
  /** View 1: the page's server-rendered `RecipeView`. */
  first: ReactNode;
}) {
  const [timings, setTimings] = useState<Timing[]>([]);
  const [paint, setPaint] = useState<Record<string, number>>({});
  const [serverView, setServerView] = useState<ReactNode>(null);
  const [jsonRecipe, setJsonRecipe] = useState<Recipe | null>(null);
  const [draft, setDraft] = useState<Recipe | null>(null);
  const [serverDraft, setServerDraft] = useState<ReactNode>(null);
  const [dupes, setDupes] = useState<string[] | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  /* Hidden copies, for the memory per hidden view (`<Activity>`). */
  const [hidden, setHidden] = useState<ReactNode[]>([]);

  const time = (what: string, start: number) =>
    requestAnimationFrame(() =>
      setTimings((all) => [
        ...all,
        { what, ms: Math.round(performance.now() - start) },
      ]),
    );

  useEffect(() => {
    const nav = performance.getEntriesByType("navigation")[0] as
      PerformanceNavigationTiming | undefined;
    const fcp = performance
      .getEntriesByType("paint")
      .find((entry) => entry.name === "first-contentful-paint");
    /* After the first frame: hydration done, the paint entries in. */
    const frame = requestAnimationFrame(() =>
      setPaint({
        responseEnd: Math.round(nav?.responseEnd ?? -1),
        firstContentfulPaint: Math.round(fcp?.startTime ?? -1),
        hydrated: Math.round(performance.now()),
      }),
    );
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (serverView) requestAnimationFrame(() => setDupes(duplicateIds()));
  }, [serverView]);

  return (
    <main className="p-4" data-testid="recipe-views-spike">
      <div className="my-2 flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="open-server"
          onClick={async () => {
            const start = performance.now();
            setServerView(await renderRecipeView(slug));
            time("server function view", start);
          }}
        >
          Open in a view (server function)
        </button>
        <button
          type="button"
          data-testid="open-json"
          onClick={async () => {
            const start = performance.now();
            const response = await fetch(
              `/api/recipe/${encodeURIComponent(slug)}`,
            );
            const recipe = (await response.json()) as Recipe;
            setJsonRecipe(recipe);
            setDraft(recipe);
            time("JSON endpoint view", start);
          }}
        >
          Open in a view (JSON)
        </button>
        <button
          type="button"
          data-testid="open-server-draft"
          disabled={!draft}
          onClick={async () => {
            if (!draft) return;
            const start = performance.now();
            setServerDraft(await renderRecipeView(slug, draft));
            time("server function draft view", start);
          }}
        >
          Render the draft on the server
        </button>
        <button
          type="button"
          data-testid="hide-copies"
          onClick={async () => {
            const copies: ReactNode[] = [];
            /* One at a time: actions are dispatched in turn anyway. */
            for (let i = 0; i < 5; i++) {
              copies.push(await renderRecipeView(slug));
            }
            setHidden(copies);
          }}
        >
          Keep 5 hidden copies
        </button>
        <button
          type="button"
          data-testid="drop-copies"
          onClick={() => setHidden([])}
        >
          Drop the hidden copies
        </button>
        <button
          type="button"
          data-testid="open-plan"
          onClick={() => setPlanOpen(true)}
        >
          Open the plan in a view
        </button>
        <button
          type="button"
          data-testid="add-to-plan"
          onClick={async () => {
            const start = performance.now();
            /* The house pattern: the action with plain arguments, awaited
             * in the handler, its answer an object (GroupPicker's). */
            const answer = await addRecipeToGroup(group, slug);
            time("action: add to plan", start);
            setAdded("ok" in answer ? `Added to ${answer.name}` : answer.error);
            if ("ok" in answer) announce({ kind: "group", slug: group });
          }}
        >
          Add to plan (action, no form)
        </button>
      </div>
      {draft ? (
        <label className="block">
          Draft name{" "}
          <input
            data-testid="draft-name"
            className="border px-1"
            defaultValue={draft.name}
            onInput={(event) => {
              const name = event.currentTarget.value;
              setDraft((d) => (d ? { ...d, name } : d));
            }}
          />
        </label>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <section data-testid="recipe-view-first">{first}</section>
        <section data-testid="recipe-view-second">
          {serverView}
          {jsonRecipe ? (
            <RecipeJsonView recipe={jsonRecipe} testId="json-view" />
          ) : null}
          {draft ? <RecipeJsonView recipe={draft} testId="draft-view" /> : null}
          {serverDraft ? (
            <div data-testid="server-draft-view">{serverDraft}</div>
          ) : null}
          {added ? <p data-testid="added">{added}</p> : null}
          {planOpen ? <PlanView group={group} /> : null}
          <div data-testid="hidden-count" data-count={hidden.length}>
            {hidden.map((copy, i) => (
              <Activity key={i} mode="hidden">
                {copy}
              </Activity>
            ))}
          </div>
        </section>
      </div>
      <pre data-testid="recipe-views-status" className="text-xs">
        {JSON.stringify({
          paint,
          timings,
          duplicateIds: dupes,
          serverRenderedAt,
        })}
      </pre>
    </main>
  );
}
