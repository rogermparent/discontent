/** The feature form's fields as a merge reads them (`threeWayMerge.ts`). */
import type { FormFields } from "@discontent/cms/forms/readFormFields";
import type { FeaturedRecipe } from "../../../controller/types";
import { mergeDateLines, mergeTextLines } from "../recipeMerge";
import { fieldDate, fieldText } from "../useFieldsDraft";
import type { FormKind } from "../useVersionedForm";

const KINDS = ["term", "group", "recipe"] as const;

/**
 * What it features. One field, though the record has three: a recipe picked
 * on one side and a group on the other are two answers to one question.
 */
interface FeatureTarget {
  kind: (typeof KINDS)[number];
  slug: string;
}

export interface FeatureValues {
  target: FeatureTarget;
  note: string;
  slug: string;
  date?: number;
}

const targetOf = (
  read: (kind: FeatureTarget["kind"]) => string | undefined,
) => {
  /* The form's own order: the newest kind that is there. */
  const kind = KINDS.find((one) => read(one) !== undefined) ?? "recipe";
  return { kind, slug: read(kind) ?? "" };
};

/** As the form's fields take it. */
export const featureOf = ({
  target,
  note,
  date,
}: FeatureValues): Partial<FeaturedRecipe> => ({
  [target.kind]: target.slug,
  note,
  date,
});

export const FEATURE_FORM: FormKind<FeaturedRecipe, FeatureValues> = {
  noun: "feature",
  valuesOf: (feature, slug) => ({
    target: targetOf((kind) => feature[kind] || undefined),
    note: feature.note ?? "",
    slug,
    date: feature.date,
  }),
  fromFields: (fields: FormFields) => ({
    target: targetOf((kind) => fieldText(fields, kind)),
    note: fieldText(fields, "note") ?? "",
    slug: fieldText(fields, "slug") ?? "",
    date: fieldDate(fields, "date"),
  }),
  mergeFields: [
    {
      key: "target",
      label: "What it features",
      join: "whole",
      lines: (value) => {
        const { kind, slug } = value as FeatureTarget;
        return slug ? [`${kind}: ${slug}`] : [];
      },
    },
    { key: "note", label: "Note", join: "whole", lines: mergeTextLines },
    {
      key: "slug",
      label: "Address (slug)",
      join: "whole",
      lines: mergeTextLines,
    },
    { key: "date", label: "Date", join: "whole", lines: mergeDateLines },
  ],
};
