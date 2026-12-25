"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Repeat } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { cn } from "@discontent/component-library/lib/utils";
import {
  isActionError,
  type ShoppingActionResult,
} from "../../util/shoppingActionResult";
import {
  USUAL_WEEKS,
  usualKey,
  usualRows,
  NO_USUALS,
  type ShoppingUsuals,
  type UsualLine,
  type UsualOffer,
  type UsualRow,
} from "../../util/shoppingUsuals";
import type { ShoppingRow } from "../../util/shoppingView";
import { panelClass } from "./parts";
import type { ShoppingMode } from "./shopState";
import type { RowHandlers } from "./ShoppingRowView";
import type { ShoppingList } from "./useShoppingList";

/** The usuals and their actions, where the editor serves the page. */
export interface ShoppingUsualsSurface {
  usuals: ShoppingUsuals;
  /** Rejects when the editor can't say. */
  load(): Promise<{
    usuals: ShoppingUsuals;
    offers: UsualOffer[];
    bought: UsualLine[];
  }>;
  change(
    patch: unknown,
  ): Promise<ShoppingActionResult<{ usuals: ShoppingUsuals }>>;
}

const NOTHING: { offers: UsualOffer[]; bought: UsualLine[]; at: number } = {
  offers: [],
  bought: [],
  at: 0,
};

/** "milk", "milk and eggs", "milk, eggs and bread". */
function sentence(names: readonly string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

interface UsualsPatch {
  add?: string[];
  remove?: string[];
  decline?: string[];
}

/** The usuals as Plan holds them: its panel and its rows' menus change them. */
export interface UsualsState {
  usuals: ShoppingUsuals;
  offers: UsualOffer[];
  bought: UsualLine[];
  /** When `bought` was read, ms. */
  at: number;
  saving: boolean;
  note: string;
  /** The last change was refused: `note` says why. */
  refused: boolean;
  setNote(note: string): void;
  /** One change; `false` when it was refused, and `note` says why. */
  change(patch: UsualsPatch, said: string): Promise<boolean>;
}

/**
 * Nothing where the page has no usuals (`surface` missing). What was typed and
 * bought is read each time Plan is opened: after a trip it has changed.
 */
export function useUsuals(
  surface: ShoppingUsualsSurface | undefined,
  mode: ShoppingMode,
): UsualsState | undefined {
  const [usuals, setUsuals] = useState(surface?.usuals ?? NO_USUALS);
  const [learned, setLearned] = useState(NOTHING);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  const [refused, setRefused] = useState(false);

  const changes = useRef(0);

  /* Read after the page has shown: it looks through six weeks of history. */
  const load = mode === "plan" ? surface?.load : undefined;
  useEffect(() => {
    if (!load) return;
    let live = true;
    const read = async (): Promise<void> => {
      const before = changes.current;
      const answer = await load();
      if (!live) return;
      /* A usual made meanwhile isn't in it. */
      if (changes.current !== before) return read();
      setUsuals(answer.usuals);
      setLearned({
        offers: answer.offers,
        bought: answer.bought,
        at: Date.now(),
      });
    };
    /* Offline: the usuals as the page came with them. */
    read().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [load]);

  const save = surface?.change;
  const change = useCallback(
    async (patch: UsualsPatch, said: string) => {
      if (!save) return false;
      setSaving(true);
      setNote("");
      setRefused(false);
      try {
        const answer = await save(patch);
        if (isActionError(answer)) {
          setNote(answer.error);
          setRefused(true);
          return false;
        }
        changes.current += 1;
        setUsuals(answer.usuals);
        setNote(said);
        return true;
      } catch {
        setNote("Couldn’t reach the editor. Nothing was changed.");
        setRefused(true);
        return false;
      } finally {
        setSaving(false);
      }
    },
    [save],
  );
  const known = new Set([...usuals.items, ...usuals.declined].map(usualKey));
  return surface
    ? {
        usuals,
        ...learned,
        offers: learned.offers.filter(({ text }) => !known.has(usualKey(text))),
        saving,
        note,
        refused,
        setNote,
        change,
      }
    : undefined;
}

/**
 * A row's menu, at home and in the store, makes the row a usual: its line as
 * typed, or its name when it adds up several.
 */
export function usualHandler(
  { usuals, saving, note, refused, change }: UsualsState,
  list: ShoppingList,
): NonNullable<RowHandlers["usual"]> {
  const keys = new Set(usuals.items.map(usualKey));
  const lineOf = (row: ShoppingRow) =>
    list.items.find(
      (item) => item.manual && row.ids.length === 1 && item.id === row.ids[0],
    )?.text ?? row.name;
  return {
    is: (row) => keys.has(usualKey(lineOf(row))),
    make: (row) => {
      const line = lineOf(row);
      void change({ add: [line] }, `${line} is a usual now.`);
    },
    saving,
    ...(refused ? { note } : {}),
  };
}

/**
 * "Your usuals" (`docs/shopping-usuals.md`), at home: what is bought every
 * week, ticked and added with one tap. What is on the list already is left
 * out, and what was bought this week starts unticked. Under it, what was typed
 * in most of the last weeks is offered as a usual. Adding works offline, as a
 * typed line does; changing the usuals needs the editor. Nothing shows until
 * there is a usual or a question: a row's menu makes the first one too.
 */
export function Usuals({
  list,
  state,
}: {
  list: ShoppingList;
  state: UsualsState;
}) {
  const { usuals, offers, bought, at, saving, note, setNote, change } = state;
  const heading = useRef<HTMLHeadingElement>(null);
  const ids = { heading: useId(), add: useId() };
  /* Picked by hand, by key; else a row is, unless it has been bought. */
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [text, setText] = useState("");

  const rows = useMemo(
    () => usualRows(usuals.items, list.items, bought, at),
    [usuals.items, list.items, bought, at],
  );
  const open = rows.filter((row) => !row.onList);
  const wanted = (row: UsualRow) =>
    picked[row.key] ?? !(row.bought || row.ticked);
  const ticked = open.filter(wanted);
  const onList = rows.filter((row) => row.onList);

  const addTicked = async () => {
    const result = await list.add({ items: ticked.map((row) => row.text) });
    if (!result) return;
    setPicked({});
    setNote(`Added ${sentence(ticked.map((row) => row.text))}.`);
    /* The button may be gone: nothing left to add. */
    heading.current?.focus();
  };
  /* An answered question or a removed usual goes, its buttons with it. */
  const answer = async (...args: Parameters<typeof change>) => {
    if (await change(...args)) heading.current?.focus();
  };
  const off = saving || list.offline;

  const addForm = (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const line = text.trim();
        if (!line) return;
        void change({ add: [line] }, `${line} is a usual now.`).then((done) => {
          if (done) setText("");
        });
      }}
    >
      <label htmlFor={ids.add} className="sr-only">
        A new usual
      </label>
      <Input
        id={ids.add}
        value={text}
        maxLength={300}
        placeholder="milk"
        className="h-10 min-w-0 flex-1"
        onChange={(event) => setText(event.target.value)}
      />
      <Button
        type="submit"
        variant="outline"
        className="h-10"
        disabled={off || !text.trim()}
      >
        Make it a usual
      </Button>
    </form>
  );

  if (rows.length === 0 && offers.length === 0 && !note) return null;
  return (
    <section
      className={cn(panelClass, "flex flex-col gap-2")}
      aria-labelledby={ids.heading}
      data-testid="shopping-usuals"
    >
      <h2
        id={ids.heading}
        ref={heading}
        tabIndex={-1}
        className="flex items-center gap-2 text-sm font-semibold outline-none"
      >
        <Repeat aria-hidden className="size-4 shrink-0" />
        Your usuals
      </h2>

      {rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          What you buy most weeks, added with one tap.
        </p>
      )}
      {open.length > 0 && (
        <>
          <ul className="flex flex-col">
            {open.map((row) => (
              <li key={row.key}>
                <label className="flex min-h-10 items-center gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-primary"
                    checked={wanted(row)}
                    onChange={(event) =>
                      setPicked({
                        ...picked,
                        [row.key]: event.target.checked,
                      })
                    }
                  />
                  <span className="min-w-0 flex-1 break-words">{row.text}</span>
                  {(row.bought || row.ticked) && (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {row.bought ? "bought this week" : "ticked on the list"}
                    </span>
                  )}
                </label>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            className="h-10"
            disabled={ticked.length === 0 || list.working}
            onClick={() => void addTicked()}
          >
            Add {ticked.length} to the list
          </Button>
        </>
      )}
      {onList.length > 0 && (
        <p className="text-xs text-muted-foreground">
          On the list already: {sentence(onList.map((row) => row.text))}.
        </p>
      )}

      {offers.map((offer) => (
        <div
          key={offer.text}
          className="flex flex-col gap-1.5 border-t border-border pt-2"
          data-testid="shopping-usual-offer"
        >
          <p className="text-sm">
            You’ve added {offer.name} in {offer.weeks} of the last {USUAL_WEEKS}{" "}
            weeks.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-10"
              disabled={off}
              aria-label={`Make ${offer.name} a usual`}
              onClick={() =>
                void answer(
                  { add: [offer.text] },
                  `${offer.text} is a usual now.`,
                )
              }
            >
              Make it a usual
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-10"
              disabled={off}
              aria-label={`No, ${offer.name} isn’t a usual`}
              onClick={() =>
                void answer(
                  { decline: [offer.text] },
                  `${offer.name} won’t be asked about again.`,
                )
              }
            >
              No
            </Button>
          </div>
        </div>
      ))}

      {rows.length === 0 ? (
        addForm
      ) : (
        <details className="text-sm">
          <summary className="min-h-10 cursor-pointer py-2 text-muted-foreground">
            Change your usuals
          </summary>
          <ul className="mb-2 flex flex-col divide-y divide-border border-y border-border">
            {rows.map((row) => (
              <li key={row.key} className="flex items-center gap-2 py-1">
                <span className="min-w-0 flex-1 break-words">{row.text}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-10"
                  disabled={off}
                  aria-label={`Remove ${row.text} from your usuals`}
                  onClick={() =>
                    void answer(
                      { remove: [row.text] },
                      `${row.text} isn’t a usual any more.`,
                    )
                  }
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
          {addForm}
        </details>
      )}
      <p role="status" className="text-xs text-muted-foreground empty:hidden">
        {note}
      </p>
    </section>
  );
}
