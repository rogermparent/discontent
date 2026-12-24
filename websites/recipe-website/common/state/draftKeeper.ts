/**
 * One open form's draft (70d), framework-free: what is typed in the form is
 * written to the app's stored state (`kinds.ts`, `draft`) as it is typed, and
 * put back when the form is opened again. `useDraft.ts` ties it to a form.
 *
 * - **Every open form writes a draft of its own**, `<item>~<id>`, so two
 *   windows on one recipe never write over each other. A form that opens
 *   takes over the item's newest draft; the form that had it finds that out
 *   at its next change, and goes on under a new id.
 * - **Nothing is written until the person does something here**, and nothing
 *   while the form says what it started with.
 * - **A draft is one person's** (D8). It is read and written only while the
 *   same person is known to be signed in, so typing that was still on its way
 *   to storage at sign-out doesn't land after it.
 */
import { newId } from "../shell/instance";
import type { AppState } from "./appState";
import { draft, type Draft } from "./kinds";

/** A form, read. */
export interface DraftReading<Held> {
  held: Held;
  /** What to call it: the name typed so far. */
  title: string;
  /** The version of the item it is over; null for a new one. */
  over: string | null;
  /** Files picked: named, since only words are kept. */
  files: string[];
  /** It says what the page's own item says: there is nothing to keep. */
  pristine: boolean;
}

export type DraftOf<Held> = Omit<Draft, "held"> & { held: Held };

/** What the keeper needs of the form, as it is now. */
export interface DraftForm<Held> {
  /** What the draft is of: `recipe/apple-pie`, `new-recipe`. */
  item: string;
  /**
   * More places to look for one: a recipe's former slugs, or, with a slash
   * at the end, everything under a name.
   */
  also?: readonly string[];
  /** Whether the item's newest draft goes in by itself. */
  auto: boolean;
  /** Undefined while the form can't be read. */
  read(): DraftReading<Held> | undefined;
  /** Fill the form with a draft, or with the page's own item (null). */
  restore(found: DraftOf<Held> | null): void;
  /** The item changed since the draft, and the form can't join the two. */
  outdated?(found: DraftOf<Held>): boolean;
  /** Which draft this page had, for when it is come back to. */
  memory: { read(): string | undefined; write(about: string | null): void };
}

export interface DraftListed {
  about: string;
  title: string;
  at: number;
}

export interface DraftView {
  /** Typing is kept: the person is known. */
  keeping: boolean;
  /** The draft the form was filled with. */
  brought: { at: number; files: readonly string[] } | null;
  /** One made before the item changed, waiting for a word. */
  waiting: DraftListed | null;
  /** It was just thrown away, and can be had back. */
  discarded: boolean;
  /** The item's other drafts. */
  others: readonly DraftListed[];
  /** Files picked in the form now, which leaving it would lose. */
  files: readonly string[];
  /**
   * Storage is full or blocked, or the person signed out: leaving the form
   * would lose the rest too.
   */
  unkept: boolean;
}

export const NO_DRAFT: DraftView = {
  keeping: false,
  brought: null,
  waiting: null,
  discarded: false,
  others: [],
  files: [],
  unkept: false,
};

/** Typing is written at most this often. */
const SAVE_MS = 400;

/** What a person can do to a form, heard before the form hears it. */
const ACTS = [
  "focusin",
  "pointerdown",
  "keydown",
  "beforeinput",
  "input",
  "change",
  "click",
  "drop",
  "paste",
  "cut",
] as const;

export type DraftKeeper<Held> = ReturnType<typeof createDraftKeeper<Held>>;

export function createDraftKeeper<Held>(getStore: () => AppState) {
  const me = newId();
  const listeners = new Set<() => void>();
  let view = NO_DRAFT;
  let form: DraftForm<Held> | undefined;
  /** Who the drafts are, once known; the form stays theirs. */
  let person: string | null = null;
  /** This form's draft, as last written or taken over. */
  let about: string | null = null;
  let own: DraftOf<Held> | null = null;
  /** The form as the person's first act found it. */
  let start: string | undefined;
  /** The form as last looked at. */
  let last: string | undefined;
  let dropped: DraftOf<Held> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const publish = (next: Partial<DraftView>) => {
    view = { ...view, ...next };
    for (const listener of listeners) listener();
  };
  const textOf = (reading: DraftReading<Held>) =>
    JSON.stringify([reading.held, reading.over, reading.files]);
  const mayKeep = () => person !== null && getStore().person() === person;

  const listed = (): DraftListed[] => {
    if (!form || !mayKeep()) return [];
    const store = getStore();
    return [form.item, ...(form.also ?? [])]
      .flatMap((item) =>
        store.all(draft, item.endsWith("/") ? item : `${item}~`),
      )
      .filter((found) => found.about !== about)
      .map(({ about, value: { title, at } }) => ({ about, title, at }))
      .sort((a, b) => b.at - a.at);
  };

  /** Takes this form's draft away, unless another window has gone on in it. */
  const forget = () => {
    if (about) {
      const store = getStore();
      const there = store.get(draft, about);
      if (there && (there.by === me || there.at === own?.at)) {
        store.set(draft, about, undefined);
      }
      form?.memory.write(null);
    }
    about = null;
    own = null;
  };
  /** Leaves it for later, whole. */
  const putAside = () => {
    if (about && own && getStore().get(draft, about)?.by === me) {
      getStore().set(draft, about, { ...own, by: "" });
    }
    form?.memory.write(null);
    about = null;
    own = null;
  };

  const write = (next: DraftOf<Held>): boolean => {
    const store = getStore();
    const item = form!.item;
    const there = about ? store.get(draft, about) : undefined;
    if (
      there &&
      there.by !== me &&
      !(there.by === "" && there.at === own?.at)
    ) {
      about = null;
    } else if (about && !about.startsWith(`${item}~`)) {
      /* The item has another name now: a new recipe that began an import. */
      store.set(draft, about, undefined);
      about = null;
    }
    about ??= `${item}~${newId()}`;
    own = next;
    form!.memory.write(about);
    return store.set(draft, about, next);
  };

  const save = () => {
    clearTimeout(timer);
    timer = undefined;
    if (start === undefined || !form || person === null) return;
    const now = form.read();
    if (!now) return;
    const text = textOf(now);
    if (text === (last ?? start)) return;
    if (!mayKeep()) {
      /* Signed out meanwhile, here or in another window. */
      if (!view.unkept) publish({ unkept: true });
      return;
    }
    last = text;
    if (now.pristine) {
      forget();
      publish({ brought: null, files: [], unkept: false, others: listed() });
      return;
    }
    const { pristine: _pristine, ...rest } = now;
    const kept = write({ ...rest, at: Date.now(), by: me });
    if (
      kept === view.unkept ||
      view.discarded ||
      now.files.join("\n") !== view.files.join("\n")
    ) {
      publish({ files: now.files, unkept: !kept, discarded: false });
    }
  };
  const touch = () => {
    timer ??= setTimeout(save, SAVE_MS);
  };

  /** The form was filled anew: what it says now is where it starts. */
  const startOver = () => {
    start = undefined;
    last = undefined;
    clearTimeout(timer);
    timer = undefined;
  };
  const fill = (found: DraftOf<Held>) => {
    startOver();
    form!.restore(found);
    publish({
      brought: { at: found.at, files: found.files },
      waiting: null,
      discarded: false,
      files: [],
      unkept: false,
      others: listed(),
    });
  };
  const take = (id: string) => {
    const store = getStore();
    const found = store.get(draft, id) as DraftOf<Held> | undefined;
    if (!found || !form) return;
    about = id;
    own = { ...found, by: me };
    store.set(draft, id, own);
    form.memory.write(id);
    fill(own);
  };

  /** Known who is here: is there a draft to go on with? */
  const arrive = () => {
    if (person !== null || !form) return;
    person = getStore().person();
    if (person === null) return;
    const now = start === undefined ? undefined : form.read();
    publish({ keeping: true });
    if (now && textOf(now) !== start) {
      /* Typed in already: that stands, and the older ones are offered. */
      publish({ others: listed() });
      touch();
      return;
    }
    const all = listed();
    const id =
      [form.memory.read()].find(
        (one) => one !== undefined && getStore().get(draft, one),
      ) ?? (form.auto ? all[0]?.about : undefined);
    const found =
      id && (getStore().get(draft, id) as DraftOf<Held> | undefined);
    if (!id || !found) {
      if (all.length > 0) publish({ others: all });
    } else if (form.outdated?.(found)) {
      publish({
        waiting: { about: id, title: found.title, at: found.at },
        others: all.filter((one) => one.about !== id),
      });
    } else {
      take(id);
    }
  };

  const act = ({ type }: Event) => {
    if (start === undefined) {
      const now = form?.read();
      if (now) {
        /* Filled in with no key or press before it (a password manager, a
         * voice): the field already says the new text. */
        const typed = type === "input" || type === "change";
        start = typed && !now.pristine ? "" : textOf(now);
      }
    }
    touch();
  };

  return {
    /** The form as it is now; called on every render of it. */
    follow(next: DraftForm<Held>): void {
      form = next;
    },

    /** The form is on screen; returns what to do when it goes. */
    start(): () => void {
      const store = getStore();
      const hidden = () => {
        if (document.visibilityState === "hidden") save();
      };
      for (const type of ACTS) document.addEventListener(type, act, true);
      document.addEventListener("visibilitychange", hidden);
      window.addEventListener("pagehide", save);
      const stop = store.onPerson(arrive);
      arrive();
      return () => {
        save();
        stop();
        for (const type of ACTS) document.removeEventListener(type, act, true);
        document.removeEventListener("visibilitychange", hidden);
        window.removeEventListener("pagehide", save);
      };
    },

    /** The form may say something else, by itself: an answer arrived. */
    touch,
    /** The page's place is known only now (the app has just started). */
    remember(): void {
      if (about) form?.memory.write(about);
    },

    /** The form was saved, or its work given up: no draft is left. */
    finish(): void {
      forget();
      startOver();
    },

    discard(): void {
      save();
      dropped = own;
      forget();
      startOver();
      form?.restore(null);
      publish({
        brought: null,
        discarded: dropped !== null,
        files: [],
        unkept: false,
        others: listed(),
      });
    },
    undo(): void {
      if (!dropped || !form) return;
      save();
      putAside();
      const back = { ...dropped, by: me };
      dropped = null;
      about = `${form.item}~${newId()}`;
      own = back;
      getStore().set(draft, about, back);
      form.memory.write(about);
      fill(back);
    },

    /**
     * Something else is about to fill the form (an import, another reading):
     * what was typed waits among `item`'s drafts.
     */
    setAside(item: string): void {
      save();
      if (about && own && !about.startsWith(`${item}~`)) {
        const kept = own;
        forget();
        about = `${item}~${newId()}`;
        own = { ...kept, by: me };
        getStore().set(draft, about, own);
      }
      putAside();
      startOver();
      publish({ brought: null, discarded: false, others: listed() });
    },

    /** Another new one; this one waits among the others. */
    startNew(): void {
      save();
      putAside();
      startOver();
      form?.restore(null);
      publish({
        brought: null,
        discarded: false,
        files: [],
        unkept: false,
        others: listed(),
      });
    },
    /** Go on with one of the others, or with the one that waits. */
    open(id: string): void {
      save();
      putAside();
      take(id);
    },
    /** Throw away one that waits. */
    remove(id: string): void {
      getStore().set(draft, id, undefined);
      publish({ waiting: null, others: listed() });
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => view,
  };
}

/**
 * A save that takes the form's draft away once it is through. A save that
 * worked redirects, which reaches the page as an error thrown at the action
 * (Next's); one that was refused answers with the form's state, and the draft
 * stays, as it does when the server can't be reached.
 */
export function savesDraft<State, Answer extends State>(
  action: (state: State, formData: FormData) => Answer | Promise<Answer>,
  finish: () => void,
): (state: State, formData: FormData) => Promise<Answer> {
  return async (state, formData) => {
    try {
      const answer = await action(state, formData);
      /* Sent on by a full page load: there is no answer. */
      if (answer === undefined) finish();
      return answer;
    } catch (error) {
      const digest = (error as { digest?: unknown } | null)?.digest;
      if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT;")) {
        finish();
      }
      throw error;
    }
  };
}
