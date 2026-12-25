"use client";

/**
 * "Out of it?" on the recipe page (docs/ingredient-swaps.md): an ingredient line with
 * something in the swap table gets a button; the panel under it says what to
 * use instead and how much, what that does to a bake, and which common
 * allergen it brings in. "Use this today" puts it in the line's place here,
 * in the steps' "Uses" and in the cook view, for 12 hours, on this device.
 *
 * Everything a panel says was worked out where the page was made
 * (`util/swaps.ts`), so it works offline and on the public site, and the
 * table never ships to the browser. Nothing is written to the recipe.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from "react";
import { Check, Repeat2, TriangleAlert } from "lucide-react";
import StyledMarkdown from "@discontent/component-library/components/Markdown";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import type { Ingredient } from "../../../controller/types";
import { cookProgress, swapsToday } from "../../../state/kinds";
import { useAppState } from "../../../state/useAppState";
import { markOunces } from "../../../util/barUnits";
import type { LineSwaps, Swap } from "../../../util/swaps";
import { ViewGramsProvider } from "../Grams";
import { Multiplyable } from "../Multiplier/Multiplyable";
import { ingredientTicks } from "../Ticks/cookProgress";

interface SwapsValue {
  /** By line; null where there is nothing to use instead. */
  swaps: readonly (LineSwaps | null)[];
  /** By line: the swap used today. */
  chosen: readonly (Swap | undefined)[];
  choose: (line: number, id: string | undefined) => void;
}

const SwapsContext = createContext<SwapsValue | undefined>(undefined);

export function SwapsProvider({
  slug,
  ingredients = [],
  swaps = [],
  children,
}: {
  slug: string;
  ingredients?: Ingredient[];
  swaps?: readonly (LineSwaps | null)[];
  children: ReactNode;
}) {
  const [kept, keep] = useAppState(swapsToday, slug);
  const names = useMemo(() => ingredientTicks(ingredients), [ingredients]);
  const choose = useCallback(
    (line: number, id: string | undefined) => {
      const next = { ...kept };
      if (id) next[names[line]] = id;
      else delete next[names[line]];
      keep(Object.keys(next).length > 0 ? next : undefined);
    },
    [keep, kept, names],
  );
  const value = useMemo<SwapsValue>(
    () => ({
      swaps,
      chosen: swaps.map((line, i) =>
        line?.swaps.find(({ id }) => id === kept?.[names[i]]),
      ),
      choose,
    }),
    [choose, kept, names, swaps],
  );
  return (
    <SwapsContext.Provider value={value}>{children}</SwapsContext.Provider>
  );
}

/** What a line has beside its words: "Show grams" and "Out of it?". */
export function LineExtrasProvider({
  grams,
  ...rest
}: ComponentProps<typeof SwapsProvider> &
  Pick<ComponentProps<typeof ViewGramsProvider>, "grams">) {
  return (
    <ViewGramsProvider grams={grams}>
      <SwapsProvider {...rest} />
    </ViewGramsProvider>
  );
}

/** What a swap says in a line's place; where its amount is for so much, that too. */
function lineText({ use, forEach }: Swap, name: string): string {
  return forEach
    ? `For each ${forEach} of ${name}: ${use.charAt(0).toLowerCase()}${use.slice(1)}`
    : use;
}

/**
 * Puts today's swaps in their lines' places, for a step's "Uses" and the cook
 * view, where no panel says what each one stands for.
 */
export function useSwapLines(): (lines: Ingredient[]) => Ingredient[] {
  const context = useContext(SwapsContext);
  return useCallback(
    (lines) =>
      context?.chosen.some(Boolean)
        ? lines.map((line, i) => {
            const swap = context.chosen[i];
            if (!swap) return line;
            const { name, what, whole } = context.swaps[i]!;
            return {
              ...line,
              ingredient: `${lineText(swap, name)} (instead of ${whole ? what : `the ${name}`})`,
            };
          })
        : lines,
    [context],
  );
}

/** The swap used today in a line's place, as the line shows it. */
export function useLineSwap(
  line: number | undefined,
): { text: string } | undefined {
  const context = useContext(SwapsContext);
  const swap = line === undefined ? undefined : context?.chosen[line];
  return swap && { text: lineText(swap, context!.swaps[line!]!.name) };
}

function SwapText({ children }: { children: string }) {
  return (
    <StyledMarkdown components={{ Multiplyable }}>
      {markOunces(children)}
    </StyledMarkdown>
  );
}

const listed = (words: readonly string[], last: "and" | "or") =>
  words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} ${last} ${words[words.length - 1]}`;

/** The panel opens without this, and works without it: offline, say. */
function OnShelf({ needs }: { needs: readonly string[] }) {
  const [Shelf, setShelf] =
    useState<ComponentType<{ needs: readonly string[] }>>();
  useEffect(() => {
    let open = true;
    import("./OnShelf")
      .then((loaded) => {
        if (open) setShelf(() => loaded.OnShelf);
      })
      .catch(() => {});
    return () => {
      open = false;
    };
  }, []);
  return Shelf ? <Shelf needs={needs} /> : null;
}

/* The theme's green and amber, darkened (lightened in the dark) enough to be
   read on the panel's tint. */
const GOOD =
  "font-semibold text-[color-mix(in_oklab,var(--success)_80%,var(--foreground))]";
const WARN =
  "font-semibold text-[color-mix(in_oklab,var(--warning)_80%,var(--foreground))]";

const BAKING = {
  works: "Works in baking.",
  changes: "Changes what you bake.",
  no: "Not for baking.",
} as const;

/** What to know before using one: the bake, the allergens, what you have. */
function SwapFacts({ swap }: { swap: Swap }) {
  const { baking, note, brings, mayBring, needs } = swap;
  const Sign = baking === "works" ? Check : TriangleAlert;
  return (
    <>
      {(baking || note) && (
        <p className="mt-1">
          {baking && (
            <span className={baking === "works" ? GOOD : WARN}>
              <Sign aria-hidden="true" className="mr-1 inline size-4" />
              {BAKING[baking]}
            </span>
          )}{" "}
          {note}
        </p>
      )}
      {(brings.length > 0 || mayBring.length > 0) && (
        <p data-testid="swap-allergens" className={cn("mt-1", WARN)}>
          <TriangleAlert aria-hidden="true" className="mr-1 inline size-4" />
          {[
            ...(brings.length ? [`Brings in ${listed(brings, "and")}.`] : []),
            ...(mayBring.length
              ? [`May bring in ${listed(mayBring, "or")}: check the label.`]
              : []),
          ].join(" ")}
        </p>
      )}
      <OnShelf needs={needs} />
    </>
  );
}

function SwapPanel({
  id,
  line,
  onChoose,
}: {
  id: string;
  line: LineSwaps;
  onChoose: (id: string) => void;
}) {
  return (
    <div
      id={id}
      role="region"
      aria-label={`Instead of ${line.name}`}
      data-testid="swap-panel"
      className="mt-1 mb-2 rounded-lg bg-accent px-3 py-3 text-sm text-accent-foreground"
    >
      <p className="font-semibold">
        Instead of <SwapText>{line.what}</SwapText>
      </p>
      <ul>
        {line.swaps.map((swap, i) => (
          <li key={swap.id} data-testid="swap" className={cn(i > 0 && "mt-3")}>
            {i > 0 && (
              <p className="border-t border-foreground/15 pt-2 font-semibold">
                Or
              </p>
            )}
            <p className="mt-1 text-base">
              {swap.forEach && `For each ${swap.forEach}: `}
              <SwapText>{swap.use}</SwapText>
            </p>
            <SwapFacts swap={swap} />
            <Button
              type="button"
              size={i === 0 ? "default" : "sm"}
              variant={i === 0 ? "default" : "outline"}
              className={cn("mt-2", i === 0 && "w-full")}
              onClick={() => onChoose(swap.id)}
            >
              Use this today
            </Button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs">
        {"From "}
        {[
          ...new Map(
            line.swaps.map(({ source }) => [source.url, source]),
          ).values(),
        ].map(({ name, url }, i) => (
          <span key={url}>
            {i > 0 && "; "}
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2"
            >
              {name}
            </a>
          </span>
        ))}
      </p>
    </div>
  );
}

/**
 * An ingredient line (`children`, its label) with its swaps: the button at
 * the end of the row, what it stands in for once one is used, and the panel.
 * Off the row once the line is gathered: you have it. A line with nothing to
 * use instead is `children` alone.
 */
export function SwapRow({
  line,
  about,
  tick,
  children,
}: {
  line: number;
  about: string;
  tick: string;
  children: ReactNode;
}) {
  const context = useContext(SwapsContext);
  const [progress] = useAppState(cookProgress, about);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const swaps = context?.swaps[line];
  if (!context || !swaps) return children;
  const chosen = context.chosen[line];
  const gathered = progress?.gathered.includes(tick) ?? false;
  /* The sign alone: for what most kitchens have, so a page of flour, butter
     and eggs isn't a column of the same words, and for a line already
     swapped, which needs the room. */
  const quiet = swaps.everyday || !!chosen;
  const choose = (swap: string | undefined) => {
    context.choose(line, swap);
    setOpen(false);
    button.current?.focus();
  };
  return (
    <div className="@container">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">{children}</div>
        {!gathered && (
          <button
            ref={button}
            type="button"
            data-testid="swap-button"
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            aria-label={`Out of it? ${swaps.name}`}
            className={cn(
              "-mr-2 inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center gap-1 rounded-md px-2 text-sm font-semibold hover:bg-accent print:hidden",
              quiet
                ? "text-muted-foreground hover:text-accent-foreground"
                : "text-primary",
            )}
            onClick={() => setOpen(!open)}
          >
            <Repeat2 aria-hidden="true" className="size-4" />
            {!quiet && (
              <span className="hidden whitespace-nowrap @2xs:inline">
                Out of it?
              </span>
            )}
          </button>
        )}
      </div>
      {chosen && (
        <p
          data-testid="swap-used"
          className="-mt-1 mb-2 pl-10 text-sm text-muted-foreground"
        >
          Instead of <SwapText>{swaps.what}</SwapText>
          <span className="print:hidden">
            {" · "}
            <button
              type="button"
              className="rounded-sm underline underline-offset-2 hover:text-foreground"
              onClick={() => choose(undefined)}
            >
              Put it back
            </button>
          </span>
        </p>
      )}
      {open && !gathered && (
        <div className="print:hidden">
          <SwapPanel id={id} line={swaps} onChoose={choose} />
        </div>
      )}
    </div>
  );
}
