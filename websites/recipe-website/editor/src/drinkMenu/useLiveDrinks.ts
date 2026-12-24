"use client";

import { useEffect, useRef, useState } from "react";
import { menuDrinkPath } from "recipe-website-common/util/menuLink";

/** What the public site answered about a drink; absent while it is asked. */
export type LiveState = "live" | "missing" | "unknown";

/**
 * Whether the public site has each drink yet: the menu's words come from
 * there, and it changes only when it is published. Asked from this browser,
 * as a guest's would, a drink at a time and each once a visit.
 */
export function useLiveDrinks(
  address: string | undefined,
  slugs: readonly string[],
): ReadonlyMap<string, LiveState> {
  const [answers, setAnswers] = useState<ReadonlyMap<string, LiveState>>(
    new Map(),
  );
  const asked = useRef(new Set<string>());
  const wanted = slugs.join(",");
  useEffect(() => {
    if (!address) return;
    for (const slug of wanted.split(",").filter(Boolean)) {
      const url = address + menuDrinkPath(encodeURIComponent(slug));
      if (asked.current.has(url)) continue;
      asked.current.add(url);
      const answer = (state: LiveState) =>
        setAnswers((before) => new Map(before).set(url, state));
      fetch(url, { cache: "no-cache", credentials: "omit" }).then(
        async (response) => {
          /* A host may answer a missing file with a page and a 200. */
          const drink = response.ok
            ? await response.json().catch(() => null)
            : null;
          answer(
            typeof drink?.name === "string"
              ? "live"
              : response.ok || response.status === 404
                ? "missing"
                : "unknown",
          );
        },
        () => {
          /* No network, perhaps: the next change of the menu asks again. */
          asked.current.delete(url);
          answer("unknown");
        },
      );
    }
  }, [address, wanted]);
  return new Map(
    slugs.flatMap((slug) => {
      const state =
        address &&
        answers.get(address + menuDrinkPath(encodeURIComponent(slug)));
      return state ? [[slug, state] as const] : [];
    }),
  );
}
