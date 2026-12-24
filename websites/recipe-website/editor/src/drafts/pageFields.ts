import type { FormFields } from "@discontent/cms/forms/readFormFields";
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
