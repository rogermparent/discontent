"use client";

import { Suspense, useRef } from "react";
import { X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  DialogClose,
  DialogRoot,
  DialogContent,
  DialogTitle,
} from "@discontent/component-library/components/ui/dialog";
import { SearchProvider } from "./SearchContext";
import { SearchInput } from "./SearchInput";
import { SearchResultsModal } from "./SearchResultsModal";
import { useSearchURLSync } from "./useSearchURLSync";
import { MassagedRecipeEntry } from "../../controller/data/read";

interface SearchFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectRecipe: (recipe: MassagedRecipeEntry) => void;
}

function SearchModalContent({
  onRecipeSelect,
}: {
  onRecipeSelect: (recipe: MassagedRecipeEntry) => void;
}) {
  useSearchURLSync(false); // Disable URL sync for modal

  return (
    <>
      <SearchInput
        placeholder="Search recipes…"
        className="px-4 pb-4 sm:px-6"
      />
      <div
        data-testid="recipe-picker-results"
        className="min-h-0 overflow-y-auto px-4 pb-4 sm:px-6 sm:pb-6"
      >
        <SearchResultsModal onRecipeSelect={onRecipeSelect} />
      </div>
    </>
  );
}

export default function SearchFormModal({
  isOpen,
  onClose,
  onSelectRecipe,
}: SearchFormModalProps) {
  const handleSelectRecipe = (recipe: MassagedRecipeEntry) => {
    onSelectRecipe(recipe);
    onClose();
  };

  /* The button that opened it, which Radix knows only as a trigger. */
  const from = useRef<Element | null>(null);

  return (
    <DialogRoot open={isOpen} onOpenChange={onClose}>
      {/* The title, Close and the search stay put; the recipes scroll. */}
      <DialogContent
        aria-describedby={undefined}
        className="flex max-h-[80dvh] w-[calc(100%-1.5rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0"
        onOpenAutoFocus={(event) => {
          from.current = document.activeElement;
          /* The search, though Close comes before it. */
          const search = (
            event.currentTarget as HTMLElement
          ).querySelector<HTMLElement>('input[type="search"]');
          if (!search) return;
          event.preventDefault();
          search.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (from.current instanceof HTMLElement) from.current.focus();
        }}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:pt-5">
          <DialogTitle>Select a recipe</DialogTitle>
          <DialogClose asChild>
            <Button
              type="button"
              variant="outline"
              aria-label="Close"
              className="size-11 p-0 focus-visible:ring-ring"
            >
              <X aria-hidden="true" className="size-5" />
            </Button>
          </DialogClose>
        </div>
        <Suspense fallback={<div>Loading...</div>}>
          <SearchProvider>
            <SearchModalContent onRecipeSelect={handleSelectRecipe} />
          </SearchProvider>
        </Suspense>
      </DialogContent>
    </DialogRoot>
  );
}
