"use client";

import {
  useActionState,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  BASE_VERSION_FIELD,
  type ContentFormState,
} from "@discontent/cms/forms/formState";
import readFormFields, {
  type FormFields,
} from "@discontent/cms/forms/readFormFields";
import { savesDraft } from "../../state/draftKeeper";
import { useDraftKeeper } from "../../state/useDraft";
import { sameEditValue } from "../../util/editRequest";
import type { MergeField, MergeSide } from "../../util/threeWayMerge";
import { ChangedSinceOpened } from "./ChangedSinceOpened";
import { DraftBar, draftAttributes } from "./DraftBar";
import { readPictureInputs } from "./pictureCarry";
import { useFieldsDraft } from "./useFieldsDraft";

/** What a form's edits are over: the stored item, where it is, its version. */
export interface Opened<Item> {
  item: Item;
  slug: string;
  /** `contentVersion` of the stored record: a save is refused over any other. */
  version: string;
}

const MERGED_NOTE: Record<"both" | MergeSide, string> = {
  both: "Both changes are in the form. Check them, then Submit.",
  mine: "Submit writes your version over the newer one.",
  theirs: "The form has the newer version now.",
};

/** How one kind of item's form reads, and how two changes to it join. */
export interface FormKind<Item, Values extends object> {
  /** "page", "term", "feature". */
  noun: string;
  valuesOf(item: Item, slug: string): Values;
  /** The fields as they stand, half-typed ones included. */
  fromFields(fields: FormFields): Values;
  mergeFields: readonly MergeField<Values>[];
}

/**
 * The edit form of a plain item (a page, a term, a feature): its draft
 * (`useFieldsDraft`), and what recipes' and plans' forms do when the item
 * changed since it was opened. A save posts the version the form was opened
 * on; refused over a newer one, the form keeps what was typed and `head`
 * shows what changed and offers to join the two. Nothing is written by that:
 * it fills the form, and the next save is over the newer version.
 */
export function useVersionedForm<
  Item extends object,
  Values extends object,
  State extends ContentFormState<Record<string, string[] | undefined>, object>,
>(
  { noun, valuesOf, fromFields, mergeFields }: FormKind<Item, Values>,
  {
    first,
    save,
    draft,
    title,
  }: {
    /** What the page read. Kept from then: a refresh changes no input. */
    first: Opened<Item>;
    /** The save, for the item the edits are over now. */
    save(
      over: Opened<Item>,
    ): (state: State | null, formData: FormData) => Promise<State>;
    /** Where its draft is kept: `page/about`. */
    draft: string;
    /** The field that names it. */
    title: string;
  },
): {
  formProps: ComponentProps<"form">;
  /** The top of the form: its draft, and what changed since it was opened. */
  head: ReactNode;
  /** What the fields start from, and a key that changes when they have to. */
  values: Values;
  valuesKey: string;
  /** A picture picked before the fields started again. */
  imageFile?: File;
  over: Opened<Item>;
  /** What the last save answered, until a merge or a draft comes after it. */
  answer: State;
  /** What a merge just did. */
  note?: string;
} {
  const initialState = { message: "", errors: {} } as unknown as State;
  const [over, setOver] = useState(first);
  const keeper = useDraftKeeper<FormFields>();
  const [state, dispatch] = useActionState<State, FormData>(
    savesDraft(save(over), keeper.finish),
    initialState as Awaited<State>,
  );
  const formRef = useRef<HTMLFormElement>(null);

  /* Where what the form shows came from last. */
  const [shown, setShown] = useState<{
    why: "opened" | "answer" | "draft" | "merge";
    after: unknown;
    values?: Values;
    imageFile?: File;
    note?: string;
  }>({ why: "opened", after: state });
  /* The picked file at the last Submit: React empties a form it answered. */
  const [sentFile, setSentFile] = useState<File>();
  if (shown.after !== state) {
    setShown({ why: "answer", after: state, imageFile: sentFile });
  }
  const answered = shown.why === "answer" && shown.after === state;
  const answer = answered ? state : initialState;
  const newer: Opened<Item> | undefined = answer.changed && {
    item: answer.changed.record as Item,
    slug: answer.changed.slug,
    version: answer.changed.version,
  };

  const drafts = useFieldsDraft(keeper, formRef, {
    item: draft,
    over: {
      version: over.version,
      holds: (fields) =>
        sameEditValue(fromFields(fields), valuesOf(over.item, over.slug)),
    },
    title,
    answer: state,
    onRestore() {
      /* Thrown away after a refusal: the form shows the newer version. */
      if (newer) setOver(newer);
      setShown({ why: "draft", after: state });
    },
  });

  const base = valuesOf(over.item, over.slug);
  const values =
    shown.values ?? (drafts.fields ? fromFields(drafts.fields) : base);
  /* A blank address or date keeps the one it has, as the save reads it. */
  const settled = (now: Values): Values => {
    const out = { ...now } as Record<string, unknown>;
    for (const key of ["slug", "date"]) {
      if (key in out) out[key] ||= (base as Record<string, unknown>)[key];
    }
    return out as Values;
  };

  const onMerge = (merged: Values, kept: "both" | MergeSide) => {
    if (!newer) return;
    setOver(newer);
    setShown({
      why: "merge",
      after: state,
      values: merged,
      note: MERGED_NOTE[kept],
      ...(kept !== "theirs" && formRef.current
        ? { imageFile: readPictureInputs(formRef.current).imageFile }
        : {}),
    });
  };

  const pictureOf = (item: Item) => (item as { image?: unknown }).image;
  return {
    formProps: {
      ref: formRef,
      action: dispatch,
      onSubmit({ currentTarget }) {
        setSentFile(readPictureInputs(currentTarget).imageFile);
        drafts.onSubmit();
      },
      ...draftAttributes(drafts.view),
    },
    head: (
      <>
        <DraftBar keeper={keeper} view={drafts.view} noun={noun} />
        <input type="hidden" name={BASE_VERSION_FIELD} value={over.version} />
        {newer ? (
          <ChangedSinceOpened
            key={`${drafts.fieldsKey}-${newer.version}`}
            noun={noun}
            fields={mergeFields}
            base={base}
            mine={settled(values)}
            theirs={valuesOf(newer.item, newer.slug)}
            readMine={() =>
              formRef.current
                ? settled(fromFields(readFormFields(formRef.current).fields))
                : undefined
            }
            notes={
              pictureOf(over.item) !== pictureOf(newer.item)
                ? [
                    "Its picture changed too. The newer one stays unless you set your own below.",
                  ]
                : []
            }
            onMerge={onMerge}
          />
        ) : null}
      </>
    ),
    values,
    valuesKey: `${drafts.fieldsKey}${shown.why === "merge" ? `-over-${over.version}` : ""}`,
    imageFile: shown.imageFile,
    over,
    answer,
    note: shown.note,
  };
}

/** Under the fields: why the save was refused, or what a merge just did. */
export function FormAnswer({
  message,
  note,
}: {
  message?: string;
  note?: string;
}) {
  return (
    <div id="missing-fields-error" aria-live="polite" aria-atomic="true">
      {message ? (
        <p className="mt-2 text-sm text-destructive">{message}</p>
      ) : note ? (
        <p className="mt-2 text-sm" data-testid="form-merged">
          {note}
        </p>
      ) : null}
    </div>
  );
}
