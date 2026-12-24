import set from "lodash/set";
import { BASE_VERSION_FIELD } from "./formState";
import { isSafeFormDataKey } from "./parseFormData";

/** A form's text, nested by its field names as `parseFormData` nests it. */
export type FormFields = Record<string, unknown>;

/**
 * What a form in the page says now, for keeping it while it is unfinished: no
 * validation, so a half-typed form reads as it stands. Left out are a
 * password, whatever its field is called; what the framework and the save add
 * for themselves; and files, whose names are given apart.
 */
export default function readFormFields(form: HTMLFormElement): {
  fields: FormFields;
  files: string[];
} {
  const secret = new Set(
    [...form.querySelectorAll<HTMLInputElement>('input[type="password"]')].map(
      (input) => input.name,
    ),
  );
  const fields: FormFields = {};
  const files: string[] = [];
  for (const [key, value] of new FormData(form).entries()) {
    if (
      secret.has(key) ||
      key === BASE_VERSION_FIELD ||
      key.startsWith("$") ||
      !isSafeFormDataKey(key)
    ) {
      continue;
    }
    if (typeof value === "string") set(fields, key, value);
    else if (value.size > 0) files.push(value.name);
  }
  return { fields, files };
}
