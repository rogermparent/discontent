"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { RecipeDraft } from "recipe-website-common/components/Form/recipeDraft";
import {
  CHANGE_ID_FIELD,
  SAVE_AS_FIELD,
  type RecipeFormState,
} from "recipe-website-common/controller/formState";
import type {
  DraftOf,
  DraftReading,
} from "recipe-website-common/state/draftKeeper";
import type { Edit } from "recipe-website-common/util/awayChanges";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { editorReachable } from "../pwa/editorReachable";
import { isOffline } from "../pwa/offlineState";
import { REACH_MS, useOutbox } from "./OutboxProvider";
import { newChangeId } from "./store";
import { keptText } from "./words";

type Save = (
  state: RecipeFormState,
  formData: FormData,
) => Promise<RecipeFormState>;

const AWAY = "The editor is out of reach";

/** Nothing here is the person's: the save's own fields, and React's. */
const own = (name: string) =>
  name === BASE_VERSION_FIELD ||
  name === CHANGE_ID_FIELD ||
  name === SAVE_AS_FIELD ||
  name.startsWith("$ACTION");

/** Why this save can't wait on the device; nothing when it can. */
function cannotWait(
  formData: FormData,
  files: readonly string[] = [],
): string | undefined {
  if (files.length > 0) {
    return `${AWAY}, and a new photo or video can’t wait on this device. Take it out to keep the rest, or save when you’re home.`;
  }
  if (formData.get("imageImportUrl")) {
    return `${AWAY}, and it’s the editor that fetches a photo from its address. Take it out to keep the rest, or save when you’re home.`;
  }
  if (formData.get(SAVE_AS_FIELD)) {
    return `${AWAY}. This one has to be saved when you’re home.`;
  }
  return undefined;
}

/** The editor answered, if only to redirect or to say that it failed. */
const answered = (error: unknown) =>
  typeof (error as { digest?: unknown } | null)?.digest === "string";

function editOf(
  { held, title, over }: DraftReading<RecipeDraft>,
  formData: FormData,
): Edit | undefined {
  const { base, away: _away, ...draft } = held;
  if (!base || over === null) return undefined;
  return {
    kind: "edit",
    recipe: base.slug,
    name: title,
    base: base.recipe,
    over,
    form: [...formData].flatMap(([name, value]) =>
      typeof value === "string" && !own(name) ? [[name, value]] : [],
    ),
    draft,
  };
}

/** A kept edit as a draft of its form (`useDraft`). */
export function draftOfEdit(
  id: string,
  at: number,
  { recipe, name, base, over, draft }: Edit,
): DraftOf<RecipeDraft> {
  return {
    held: { ...draft, base: { recipe: base, slug: recipe }, away: id },
    title: name,
    over,
    files: [],
    at,
    by: "",
  };
}

export interface KeptEdit {
  /** Where it is: on this device, saved, or waiting for the person. */
  state: "waiting" | "saved" | "stuck";
  said: string;
  href?: string;
}

/** What it needs of the form, as the form is now. */
export interface KeptEditForm {
  read(): DraftReading<RecipeDraft> | undefined;
  /** The save didn't go: fill the form again with what it held. */
  stay(): void;
  open(found: DraftOf<RecipeDraft>): void;
}

/**
 * The edit form's Save with the editor out of reach (`docs/away-changes.md`):
 * the edit is kept on the device and made once the editor answers. At home it
 * is the action's, as ever.
 *
 * `opens` is the kept edit the page was opened for (`?away=`): it goes back in
 * the form, over the recipe it was made on, and the form's own "This recipe
 * changed" asks what the editor couldn't settle.
 */
export function useKeptEdit(
  form: RefObject<KeptEditForm | undefined>,
  opens?: string,
) {
  const outbox = useOutbox();
  /** The kept edit the form's words are in. */
  const [held, setHeld] = useState<string>();
  const now = useRef({ outbox, held });
  useEffect(() => {
    now.current = { outbox, held };
  });

  const ready = outbox?.read ?? false;
  const opened = useRef(false);
  useEffect(() => {
    if (!opens || !ready || opened.current) return;
    opened.current = true;
    const kept = now.current.outbox?.waiting.find(({ id }) => id === opens);
    if (kept?.change.kind !== "edit") return;
    form.current?.open(draftOfEdit(kept.id, kept.at, kept.change));
  }, [form, opens, ready]);

  /** Save `action`, or keep the edit; `finish` when nothing is left unsaved. */
  const through =
    (action: Save, finish: () => void): Save =>
    async (state, formData) => {
      const { outbox, held } = now.current;
      if (!outbox?.signedIn) return action(state, formData);
      const id = newChangeId();
      formData.set(CHANGE_ID_FIELD, id);
      const reading = form.current?.read();
      if (!isOffline() && (await editorReachable(REACH_MS))) {
        try {
          return await action(state, formData);
        } catch (error) {
          /* It may have landed: kept under the id it was sent with. */
          if (answered(error)) throw error;
        }
      }
      const edit = reading && editOf(reading, formData);
      let message = cannotWait(formData, reading?.files) ?? "";
      if (!message) {
        try {
          if (!edit) throw new Error("The form can't be read");
          await outbox.keep(edit, id, held);
          setHeld(id);
          finish();
        } catch {
          message = `${AWAY}, and this edit couldn’t be kept to send later. What you typed is still here: save it when you’re home.`;
        }
      }
      form.current?.stay();
      return { message, errors: {} };
    };

  const waiting = outbox?.waiting.find(({ id }) => id === held);
  const sent = outbox?.sent.find(({ id }) => id === held);
  const kept: KeptEdit | undefined = waiting
    ? waiting.why
      ? { state: "stuck", said: `${waiting.why} Press Save to settle it here.` }
      : { state: "waiting", said: keptText(waiting.change) }
    : sent
      ? {
          state: "saved",
          said: sent.said,
          ...(sent.href ? { href: sent.href } : {}),
        }
      : undefined;

  return {
    through,
    kept,
    held,
    /** The form holds this kept edit's words now, or none's. */
    hold: setHeld,
    /** The form was saved: what waited with the same words in it goes. */
    saved(): void {
      if (now.current.held) void now.current.outbox?.remove(now.current.held);
    },
  };
}
