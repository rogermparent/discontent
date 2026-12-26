import type { FormFields } from "@discontent/cms/forms/readFormFields";
import type { Page } from "@discontent/pages-collection/controller/types";
import {
  mergeDateLines,
  mergeTextLines,
} from "recipe-website-common/components/Form/recipeMerge";
import type { FormKind } from "recipe-website-common/components/Form/useVersionedForm";
import {
  fieldDate,
  fieldText,
} from "recipe-website-common/components/Form/useFieldsDraft";

/** A page's fields as a draft or a refused save left them (70d). */
export const pageFromFields = (fields: FormFields) => ({
  name: fieldText(fields, "name"),
  content: fieldText(fields, "content"),
  date: fieldDate(fields, "date"),
});

export interface PageValues {
  name: string;
  content: string;
  slug: string;
  date?: number;
}

/** The page form as a merge reads it (`useVersionedForm`). */
export const PAGE_FORM: FormKind<Page, PageValues> = {
  noun: "page",
  valuesOf: ({ name, content, date }, slug) => ({
    name,
    content: content ?? "",
    slug,
    date,
  }),
  fromFields: (fields) => ({
    name: fieldText(fields, "name") ?? "",
    content: fieldText(fields, "content") ?? "",
    slug: fieldText(fields, "slug") ?? "",
    date: fieldDate(fields, "date"),
  }),
  mergeFields: [
    { key: "name", label: "Name", join: "whole", lines: mergeTextLines },
    {
      key: "content",
      label: "Content",
      join: "whole",
      lines: (value) => String(value ?? "").split("\n"),
    },
    {
      key: "slug",
      label: "Address (slug)",
      join: "whole",
      lines: mergeTextLines,
    },
    { key: "date", label: "Date", join: "whole", lines: mergeDateLines },
  ],
};
