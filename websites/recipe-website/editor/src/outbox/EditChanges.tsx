"use client";

import { Changes } from "@discontent/component-library/components/History/Changes";
import { recipeToFormValues } from "recipe-website-common/components/Form/formValues";
import { RECIPE_MERGE_FIELDS } from "recipe-website-common/components/Form/recipeMerge";
import type { Edit } from "recipe-website-common/util/awayChanges";
import { sameEditValue } from "recipe-website-common/util/editRequest";

/** What a kept edit changes: its words can be read, and copied, from here. */
export function EditChanges({ edit }: { edit: Edit }) {
  const before = recipeToFormValues(edit.base, edit.recipe);
  const after = recipeToFormValues(edit.draft.recipe, edit.draft.slug);
  const fields = RECIPE_MERGE_FIELDS.filter(
    ({ key }) => !sameEditValue(before[key], after[key]),
  );
  if (fields.length === 0) return null;
  return (
    <details className="text-sm" data-testid="outbox-edit">
      <summary className="flex min-h-9 cursor-pointer items-center">
        What you changed
      </summary>
      <dl className="flex flex-col gap-2 pb-2">
        {fields.map(({ key, label, lines }) => (
          <div key={key}>
            <dt className="font-semibold">{label}</dt>
            <dd>
              <Changes before={lines(before[key])} after={lines(after[key])} />
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
