"use client";

import React, {
  ReactNode,
  Suspense,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";
import Fraction from "fraction.js";
import { usePane } from "../../../context/PageAddress";
import { parseScale } from "../../../util/scale";
import { openingScale, recipeScale } from "../../../state/kinds";
import { useAppState } from "../../../state/useAppState";
import type { ScaleHelp } from "../../../util/scaleHelp";

interface MultiplierState {
  multiplier?: Fraction;
  input?: string;
}

const MultiplierContext = React.createContext<
  [MultiplierState, React.Dispatch<string>] | undefined
>(undefined);

/** Typed text as a multiplier: undefined is 1×, null no number (yet). */
function readMultiplier(
  input: string | undefined,
): Fraction | undefined | null {
  if (!input || input === "1") return undefined;
  try {
    return new Fraction(input);
  } catch {
    return null;
  }
}

/**
 * Reads `?scale=` (epic 32, D4) — the link a meal-plan row with a `scale`
 * makes, and a public one anybody may share.
 *
 * Client-side, after hydration: the static export has no request to read a
 * query from, so the page is built at 1× and this moves it once the browser
 * knows the URL. `useSearchParams` makes the nearest Suspense boundary render
 * client-side only, so this component sits in a boundary of its own that
 * renders nothing — the recipe around it still prerenders whole (the MakePage
 * pattern, scoped down to the one hook). A value `parseScale` refuses (zero, a
 * negative, junk) is ignored, and the page stays at 1×.
 */
function WindowScaleLink({ onLink }: { onLink: OnLink }) {
  return <ScaleLink param={useSearchParams().get("scale")} onLink={onLink} />;
}

type OnLink = (scale: string | null) => void;

function ScaleLink({
  param,
  onLink,
}: {
  param: string | null;
  onLink: OnLink;
}) {
  const link = param !== null && parseScale(param) ? param.trim() : null;
  useLayoutEffect(() => onLink(link), [link, onLink]);
  return null;
}

/**
 * On a drink (42c2), how many drinks the recipe makes at 1× — the scaler then
 * counts drinks (`util/drinkCount`). `undefined` for everything else, and for
 * a drink whose yield counts something other than drinks.
 */
const DrinkBaseContext = React.createContext<number | undefined>(undefined);

/** The recipe's pan and amounts, for "My pan" and "What I have". */
const ScaleHelpContext = React.createContext<ScaleHelp | undefined>(undefined);

/**
 * The recipe's scale. What the reader sets is the app's stored state
 * (`state/kinds.ts`, `recipeScale`), so it is there however the recipe is
 * opened again; a link's own scale stands until the reader changes it.
 */
export function MultiplierProvider({
  children,
  slug,
  drinkBase,
  scaleHelp,
}: {
  children: ReactNode;
  slug: string;
  drinkBase?: number;
  scaleHelp?: ScaleHelp;
}) {
  const [link, setLink] = useState<string | null>(null);
  const pane = usePane();
  const [kept, keep] = useAppState(recipeScale, slug);
  const input = openingScale(kept, link);

  const value = useMemo<[MultiplierState, React.Dispatch<string>]>(
    () => [
      { input, multiplier: readMultiplier(input) ?? undefined },
      (typed) => {
        if (readMultiplier(typed) !== null) keep({ input: typed, over: link });
      },
    ],
    [input, keep, link],
  );

  return (
    <MultiplierContext.Provider value={value}>
      <DrinkBaseContext.Provider value={drinkBase}>
        <ScaleHelpContext.Provider value={scaleHelp}>
          {pane ? (
            <ScaleLink
              param={new URLSearchParams(pane.search).get("scale")}
              onLink={setLink}
            />
          ) : (
            <Suspense fallback={null}>
              <WindowScaleLink onLink={setLink} />
            </Suspense>
          )}
          {children}
        </ScaleHelpContext.Provider>
      </DrinkBaseContext.Provider>
    </MultiplierContext.Provider>
  );
}

/** The drink count at 1× when the scaler counts drinks (42c2). */
export function useDrinkBase(): number | undefined {
  return React.useContext(DrinkBaseContext);
}

/** None on a drink, or with no amount to scale. */
export function useScaleHelp(): ScaleHelp | undefined {
  return React.useContext(ScaleHelpContext);
}

export function useMultiplier() {
  const context = React.useContext(MultiplierContext);
  if (context === undefined) {
    throw new Error("useMultiplier must be used within a MultiplierProvider");
  }
  return context;
}
