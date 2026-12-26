/** The term form's fields as a merge reads them (`threeWayMerge.ts`). */
import type { FormFields } from "@discontent/cms/forms/readFormFields";
import type { TagTerm } from "../../../controller/types";
import { mergeTextLines } from "../recipeMerge";
import { fieldList, fieldText } from "../useFieldsDraft";
import type { FormKind } from "../useVersionedForm";

/** A record, or what the page starts one from when there is none yet. */
export type TermItem = Partial<TagTerm>;

export interface TermValues {
  label: string;
  description: string;
  parent: string;
  pinned: string[];
  aliases: string[];
  /** Only ever typed here: the record names a file, not where it came from. */
  imageImportUrl: string;
  clearImage: boolean;
}

const listLines = (value: unknown) => [...(value as string[])];

export const TERM_FORM: FormKind<TermItem, TermValues> = {
  noun: "term",
  valuesOf: ({ label, description, parent, pinned, aliases }) => ({
    label: label ?? "",
    description: description ?? "",
    parent: parent ?? "",
    pinned: pinned ?? [],
    aliases: aliases ?? [],
    imageImportUrl: "",
    clearImage: false,
  }),
  fromFields: (fields: FormFields) => ({
    label: fieldText(fields, "label") ?? "",
    description: fieldText(fields, "description") ?? "",
    parent: fieldText(fields, "parent") ?? "",
    pinned: fieldList(fields, "pinned"),
    aliases: fieldList(fields, "aliases"),
    imageImportUrl: fieldText(fields, "imageImportUrl") ?? "",
    clearImage: Boolean(fieldText(fields, "clearImage")),
  }),
  mergeFields: [
    { key: "label", label: "Label", join: "whole", lines: mergeTextLines },
    {
      key: "description",
      label: "Description",
      join: "whole",
      lines: mergeTextLines,
    },
    { key: "parent", label: "Parent", join: "whole", lines: mergeTextLines },
    /* In order: the order is what a pin is for. */
    { key: "pinned", label: "Pinned recipes", join: "parts", lines: listLines },
    { key: "aliases", label: "Aliases", join: "words", lines: listLines },
  ],
};
