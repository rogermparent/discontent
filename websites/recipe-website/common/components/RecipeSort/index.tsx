"use client";

import { useMemo } from "react";
import {
  createColumnHelper,
  createSortedRowModel,
  rowSortingFeature,
  sortFn_basic,
  sortFn_text,
  tableFeatures,
  useTable,
  type SortingState,
} from "@tanstack/react-table";
import { MassagedRecipeEntry } from "../../controller/data/read";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@discontent/component-library/components/ui/select";

export type RecipeSort = "relevance" | "name" | "newest" | "oldest";

/*
 * Table v9 bundles only what a table names: the sorting feature, its row
 * model, and the two sort functions used. `date` names "basic" — what v8's
 * "auto" picked for a number — since "auto" now resolves only registered
 * functions.
 */
const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { text: sortFn_text, basic: sortFn_basic },
});

const columnHelper = createColumnHelper<typeof features, MassagedRecipeEntry>();
/* `columns()`, not a bare array: it keeps each column's own value type. */
const columns = columnHelper.columns([
  columnHelper.accessor("name", { id: "name", sortFn: "text" }),
  columnHelper.accessor("date", { id: "date", sortFn: "basic" }),
]);

function sortingStateFor(sort: RecipeSort): SortingState {
  switch (sort) {
    case "name":
      return [{ id: "name", desc: false }];
    case "newest":
      return [{ id: "date", desc: true }];
    case "oldest":
      return [{ id: "date", desc: false }];
    default:
      return []; // relevance / insertion order — keep input order
  }
}

/**
 * Sorts recipe entries client-side via TanStack Table's sorted row model.
 * "relevance" keeps the input order (FlexSearch relevance, or bookmark order).
 */
export function useSortedRecipes(
  recipes: MassagedRecipeEntry[] | undefined,
  sort: RecipeSort,
): MassagedRecipeEntry[] | undefined {
  const data = useMemo(() => recipes ?? [], [recipes]);
  const sorting = useMemo(() => sortingStateFor(sort), [sort]);

  const table = useTable({
    features,
    data,
    columns,
    state: { sorting },
  });

  const rows = table.getRowModel().rows;
  return useMemo(() => {
    if (!recipes) return undefined;
    return rows.map((row) => row.original);
  }, [recipes, rows]);
}

const OPTIONS: { value: RecipeSort; label: string }[] = [
  { value: "relevance", label: "Relevance" },
  { value: "name", label: "Name (A–Z)" },
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
];

/**
 * A small Sort dropdown. Pass includeRelevance=false for lists with no inherent
 * relevance ordering (e.g. bookmarks), where the first option becomes "Newest".
 */
export function RecipeSortControl({
  value,
  onChange,
  includeRelevance = true,
}: {
  value: RecipeSort;
  onChange: (value: RecipeSort) => void;
  includeRelevance?: boolean;
}) {
  const options = includeRelevance
    ? OPTIONS
    : OPTIONS.filter((o) => o.value !== "relevance");

  return (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      <span>Sort</span>
      <Select value={value} onValueChange={(v) => onChange(v as RecipeSort)}>
        <SelectTrigger
          size="sm"
          aria-label="Sort recipes"
          className="max-sm:data-[size=sm]:h-11"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem
              key={o.value}
              value={o.value}
              className="max-sm:min-h-11"
            >
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}
