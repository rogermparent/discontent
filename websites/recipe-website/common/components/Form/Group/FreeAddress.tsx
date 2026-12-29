"use client";

import { Button } from "@discontent/component-library/components/ui/button";

/**
 * R42: a plan whose address is taken is offered one like it that is free. The
 * press puts it in the form's address field and saves again, so the field
 * says what was saved, and a second refusal starts from it.
 */
export function FreeAddress({ slug }: { slug?: string }) {
  if (!slug) return null;
  return (
    <Button
      type="button"
      variant="outline"
      className="mt-2 h-auto min-h-9 max-w-full self-start whitespace-normal text-left [overflow-wrap:anywhere] max-sm:min-h-11"
      data-testid="free-address"
      onClick={({ currentTarget: { form } }) => {
        const field = form?.elements.namedItem("slug");
        if (!form || !(field instanceof HTMLInputElement)) return;
        field.value = slug;
        form.requestSubmit();
      }}
    >
      Save it at /group/{slug}
    </Button>
  );
}
