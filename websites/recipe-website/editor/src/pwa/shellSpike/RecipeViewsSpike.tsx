"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { Recipe } from "recipe-website-common/controller/types";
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
 * Times and what got in the way are in the status JSON for the spec.
 */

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
}: {
  slug: string;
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
        </section>
      </div>
      <pre data-testid="recipe-views-status" className="text-xs">
        {JSON.stringify({ paint, timings, duplicateIds: dupes })}
      </pre>
    </main>
  );
}
