"use client";

import { useState } from "react";
import { FeaturedRecipeFormState } from "recipe-website-common/controller/featuredRecipeFormState";
import { DateTimeInput } from "@discontent/component-library/components/Form/inputs/DateTime";
import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";
import { CheckboxInput } from "@discontent/component-library/components/Form/inputs/Checkbox";
import { LexicalMarkdownInput } from "@discontent/component-library/components/Form/inputs/LexicalMarkdown";
import { RECIPE_MARKDOWN } from "@discontent/component-library/components/Form/inputs/LexicalMarkdown/transformers";
import { Label } from "@discontent/component-library/components/Form";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@discontent/component-library/components/ui/toggle-group";
import { RecipeSelectInput } from "recipe-website-common/components/Form/inputs/RecipeSelect";
import { GroupSelectInput } from "recipe-website-common/components/Form/inputs/GroupSelect";
import { FeaturedRecipe } from "recipe-website-common/controller/types";
import type { FormFields } from "@discontent/cms/forms/readFormFields";
import { fieldDate, fieldText } from "../useFieldsDraft";
import { useCurrentTimezone } from "@discontent/cms/hooks/useCurrentTimezone";

/** The fields as a draft or a refused save left them (70d). */
export function featureFromFields(
  fields: FormFields,
): Partial<FeaturedRecipe> & { slug?: string } {
  return {
    recipe: fieldText(fields, "recipe"),
    group: fieldText(fields, "group"),
    term: fieldText(fields, "term"),
    note: fieldText(fields, "note"),
    date: fieldDate(fields, "date"),
    slug: fieldText(fields, "slug"),
  };
}

/** What a feature can point at (22g/24c). Exactly one, decided by the toggle. */
type FeatureTarget = "recipe" | "group" | "term";

export default function FeaturedRecipeFields({
  featuredRecipe,
  state,
  slug,
}: {
  featuredRecipe?: Partial<FeaturedRecipe>;
  state?: FeaturedRecipeFormState;
  slug?: string;
}) {
  const { recipe, group, term, date, note } = featuredRecipe || {};
  const currentTimezone = useCurrentTimezone();
  /*
   * Seeded from the record, newest field first: editing a featured term opens
   * on Term, a featured group on Group, and everything written before 22g — all
   * of which carries `recipe` and nothing else — on Recipe. The order is the
   * same "check the newer discriminator" rule the cards and the routes follow,
   * for the same reason: it needs no migration of what is already on disk.
   */
  const [target, setTarget] = useState<FeatureTarget>(
    /* A draft may have its side chosen and nothing named yet. */
    term !== undefined ? "term" : group !== undefined ? "group" : "recipe",
  );
  /*
   * A new feature's slug is a ULID the action makes (epic 34, D9) — random,
   * so it is never rendered here: server and browser would each make a
   * different one (a hydration mismatch). The field stays blank, saying
   * "auto"; an edit shows the slug it has.
   */
  const slugPlaceholder = slug || "auto";

  return (
    <>
      <div className="mb-2 flex flex-col flex-nowrap">
        <Label>Feature a</Label>
        <ToggleGroup
          type="single"
          value={target}
          /*
           * Radix reports "" when the pressed item is toggled *off*, and a
           * feature with no target at all is not a state this form has. So an
           * empty value is ignored and the current side stays pressed.
           */
          onValueChange={(next) => next && setTarget(next as FeatureTarget)}
          variant="outline"
          size="sm"
          className="max-sm:*:min-h-11"
          aria-label="Feature a"
          data-testid="featured-target"
        >
          <ToggleGroupItem value="recipe">Recipe</ToggleGroupItem>
          <ToggleGroupItem value="group">Plan</ToggleGroupItem>
          <ToggleGroupItem value="term">Term</ToggleGroupItem>
        </ToggleGroup>
      </div>
      {/*
       * Only the active input is rendered, never both with one hidden. The
       * parser's refine requires exactly one of `recipe`/`group` to be set, and
       * an inactive field that stayed mounted would submit `""` — which the
       * trim collapses to absent, so it would in fact still parse, but only by
       * accident. Unmounting says the invariant in the markup instead of
       * relying on a coincidence two files apart.
       */}
      {target === "recipe" ? (
        <RecipeSelectInput
          label="Recipe"
          name="recipe"
          id="featured-recipe-form-recipe"
          defaultValue={recipe}
          errors={state?.errors?.recipe}
          required
        />
      ) : target === "term" ? (
        /*
         * A plain text field, not a picker (24c). There is no term *list* to
         * pick from in this phase — the records are written by 24e's seats and
         * the CLI, and the field's job is to name one. The parser puts what is
         * typed through `tagSlug`, so "Christmas Cookies" and
         * `christmas-cookies` both reach the seat as the same slug, and the
         * seat refuses one with no record.
         */
        <TextInput
          label="Term"
          name="term"
          id="featured-recipe-form-term"
          defaultValue={term}
          placeholder="christmas-cookies"
          errors={state?.errors?.term ?? state?.errors?.recipe}
        />
      ) : (
        <GroupSelectInput
          label="Plan"
          name="group"
          id="featured-recipe-form-group"
          defaultValue={group}
          /*
           * The refine reports on `recipe`, because that is the side a form
           * with neither set is looking at — so the Group input shows both, or
           * the reader would toggle over and find the field silent.
           */
          errors={state?.errors?.group ?? state?.errors?.recipe}
          required
        />
      )}
      <LexicalMarkdownInput
        dialect={RECIPE_MARKDOWN}
        label="Note"
        name="note"
        id="featured-recipe-form-note"
        defaultValue={note}
        errors={state?.errors?.note}
      />
      <details className="py-1 my-1" open>
        <summary className="text-sm font-semibold">Advanced</summary>
        <div className="flex flex-col flex-nowrap">
          <TextInput
            label="Page address"
            name="slug"
            id="featured-recipe-form-slug"
            defaultValue={slug}
            placeholder={slugPlaceholder}
            errors={state?.errors?.slug}
          />
          <DateTimeInput
            label="Date (UTC)"
            name="date"
            id="featured-recipe-form-date"
            date={date}
            currentTimezone={currentTimezone}
            errors={state?.errors?.date}
          />
          {/*
           * A target that is already featured is refused unless this is
           * ticked (epic 31, D2) — the error names the entry that holds it.
           */}
          <CheckboxInput
            name="again"
            id="featured-recipe-form-again"
            label="Feature it again, even if it is already featured"
            errors={state?.errors?.again}
          />
        </div>
      </details>
    </>
  );
}
