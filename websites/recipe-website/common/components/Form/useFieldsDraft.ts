"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import readFormFields, {
  type FormFields,
} from "@discontent/cms/forms/readFormFields";
import type { DraftKeeper, DraftView } from "../../state/draftKeeper";
import { useDraft } from "../../state/useDraft";

/** A field's text, or undefined when the form has no such field. */
export const fieldText = (
  fields: FormFields,
  name: string,
): string | undefined => {
  const value = fields[name];
  return typeof value === "string" ? value : undefined;
};

/** A list of texts: chips. None is an empty list: a form can't send one. */
export const fieldList = (fields: FormFields, name: string): string[] => {
  const value = fields[name];
  return Array.isArray(value)
    ? value.filter((one): one is string => typeof one === "string")
    : [];
};

/** A date field's time, as the server reads it (UTC). */
export const fieldDate = (
  fields: FormFields,
  name: string,
): number | undefined => {
  const time = Date.parse(`${fieldText(fields, name)}Z`);
  return Number.isNaN(time) ? undefined : time;
};

/** Short, and another for another text: which version a draft was over. */
function fingerprint(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash) ^ text.charCodeAt(i);
  }
  return `${text.length}-${(hash >>> 0).toString(36)}`;
}

/**
 * The draft of a plain form (70d): one whose fields are the browser's own and
 * whose save knows no versions (a term, a page, a feature, a menu). It hands
 * back the text to start the fields from, with a key that changes when they
 * have to start again: a draft came back, or a save was refused and React
 * has emptied the form it answered.
 *
 * A draft made over an item that says something else now isn't filled in: the
 * bar asks which to go on with.
 */
export function useFieldsDraft(
  keeper: DraftKeeper<FormFields>,
  /** The form's own: one handed back beside the rest reads as a ref whole. */
  formRef: RefObject<HTMLFormElement | null>,
  {
    item,
    also,
    auto = true,
    over = false,
    title,
    answer,
  }: {
    item: string;
    also?: readonly string[];
    auto?: boolean;
    /** The form changes something that is there already. */
    over?: boolean;
    /** The field that names it. */
    title: string;
    /** What the last save answered. */
    answer: unknown;
  },
): {
  onSubmit: () => void;
  fields: FormFields | undefined;
  fieldsKey: number;
  view: DraftView;
} {
  /** The fields as the page's own item fills them. */
  const base = useRef<string>(undefined);
  const [filled, setFilled] = useState<{ count: number; fields?: FormFields }>({
    count: 0,
  });
  const [sent, setSent] = useState<FormFields>();
  const [answered, setAnswered] = useState(answer);
  if (answer !== answered) {
    setAnswered(answer);
    if (sent) setFilled({ count: filled.count + 1, fields: sent });
  }
  const read = () =>
    formRef.current ? readFormFields(formRef.current) : undefined;

  /* Before the keeper's, which may fill the form at once. */
  useLayoutEffect(() => {
    if (base.current === undefined && formRef.current) {
      base.current = JSON.stringify(readFormFields(formRef.current).fields);
    }
  }, [formRef]);
  const view = useDraft(keeper, {
    item,
    also,
    auto,
    read() {
      const now = read();
      if (!now) return undefined;
      return {
        held: now.fields,
        title: fieldText(now.fields, title) ?? "",
        over: over ? fingerprint(base.current ?? "") : null,
        files: now.files,
        pristine:
          now.files.length === 0 && JSON.stringify(now.fields) === base.current,
      };
    },
    restore: (found) =>
      setFilled(({ count }) => ({
        count: count + 1,
        ...(found ? { fields: found.held } : {}),
      })),
    ...(over
      ? { outdated: (found) => found.over !== fingerprint(base.current ?? "") }
      : {}),
  });

  return {
    onSubmit: () => setSent(read()?.fields),
    fields: filled.fields,
    fieldsKey: filled.count,
    view,
  };
}
