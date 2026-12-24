"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, Printer, X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import type { DrinkMenuData } from "recipe-website-common/controller/data/readDrinkMenu";
import {
  drinkMenu,
  publicAddress,
  type DrinkMenuDraft,
} from "recipe-website-common/state/kinds";
import { useAppState } from "recipe-website-common/state/useAppState";
import {
  MENU_ALSO_LIMIT,
  MENU_DRINK_LIMIT,
  MENU_TITLE_LIMIT,
  menuUrl,
} from "recipe-website-common/util/menuLink";
import { qrCode } from "recipe-website-common/util/qr";
import { DrinkFinder } from "./DrinkFinder";
import { PublicAddress } from "./PublicAddress";
import { QrImage } from "./QrImage";
import { useLiveDrinks, type LiveState } from "./useLiveDrinks";

const EMPTY: DrinkMenuDraft = { title: "", also: "", drinks: [] };

/** "Negroni", "Negroni and Gimlet", "Negroni, Gimlet and 3 more". */
function someNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= 3) {
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  }
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

/** What to know about the public site before the code is shown to anyone. */
export function liveNote(
  drinks: readonly { slug: string; name: string }[],
  live: ReadonlyMap<string, LiveState>,
): { kind: "wait" | "ready" | "publish" | "unknown"; text: string } {
  const missing = drinks.filter(({ slug }) => live.get(slug) === "missing");
  if (drinks.some(({ slug }) => !live.has(slug))) {
    return { kind: "wait", text: "Checking your public site…" };
  }
  if (missing.length > 0 && missing.length === drinks.length) {
    return {
      kind: "publish",
      text: "Not ready to share: your public site doesn't have this menu yet. Build and Deploy it first.",
    };
  }
  if (missing.length > 0) {
    return {
      kind: "publish",
      text: `Guests will see only the name of ${someNames(missing.map(({ name }) => name))} until you Build and Deploy your public site again.`,
    };
  }
  if (drinks.some(({ slug }) => live.get(slug) === "unknown")) {
    return {
      kind: "unknown",
      text: "Couldn't reach your public site to check the menu works there. Open it before you share the code.",
    };
  }
  return { kind: "ready", text: "Ready: your public site has every drink." };
}

/**
 * `/drinks/menu`: choose the night's drinks, get a code guests scan. The menu
 * is all in the link (`menuLink.ts`), so nothing here is saved to the recipes
 * or published; what is being made is kept in this browser (`drinkMenu`).
 */
export function MenuMaker({
  data,
  siteAddress,
}: {
  data: DrinkMenuData;
  /** Settings › Export › Site address. */
  siteAddress?: string;
}) {
  const ids = useId();
  const [kept, keep] = useAppState(drinkMenu);
  const [ownAddress, setOwnAddress] = useAppState(publicAddress);
  const [copied, setCopied] = useState<"yes" | "no">();
  const address = ownAddress ?? siteAddress;
  const draft = kept ?? EMPTY;
  const change = (part: Partial<DrinkMenuDraft>) => {
    setCopied(undefined);
    keep({ ...draft, ...part });
  };

  const bySlug = useMemo(
    () => new Map(data.drinks.map((drink) => [drink.slug, drink])),
    [data.drinks],
  );
  /* A drink deleted or renamed since is off the menu, not a blank row. */
  const drinks = draft.drinks.flatMap((slug) => bySlug.get(slug) ?? []);
  const chosen = useMemo(() => new Set(draft.drinks), [draft.drinks]);
  const slugs = drinks.map(({ slug }) => slug);
  const setDrinks = (next: string[]) =>
    change({ drinks: next.slice(0, MENU_DRINK_LIMIT) });
  const move = (index: number, by: 1 | -1) => {
    const next = [...slugs];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setDrinks(next);
  };

  const live = useLiveDrinks(address, slugs);
  const hasMenu = drinks.length > 0 || draft.also.trim() !== "";
  const url =
    address && hasMenu
      ? menuUrl(address, {
          title: draft.title,
          also: draft.also,
          drinks: drinks.map(({ slug, menuName }) =>
            live.get(slug) === "missing" ? { slug, name: menuName } : { slug },
          ),
        })
      : undefined;
  const code = url ? qrCode(url) : null;
  const note = liveNote(drinks, live);
  const title = draft.title.trim() || "Drinks";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url!);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };

  return (
    <>
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] print:hidden">
        <div className="flex min-w-0 flex-col gap-8">
          <section
            aria-labelledby={`${ids}-menu`}
            className="flex flex-col gap-4"
          >
            <h2
              id={`${ids}-menu`}
              className="m-0 font-display text-xl font-semibold"
            >
              On the menu{" "}
              <span className="font-mono text-sm font-normal text-muted-foreground">
                {drinks.length}
              </span>
            </h2>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${ids}-title`} className="text-sm font-medium">
                Title
              </label>
              <Input
                id={`${ids}-title`}
                value={draft.title}
                maxLength={MENU_TITLE_LIMIT}
                onChange={(event) => change({ title: event.target.value })}
                placeholder="New Year's Eve"
                autoComplete="off"
                className="bg-card"
              />
            </div>
            {drinks.length === 0 ? (
              <p className="m-0 text-muted-foreground">
                Add drinks below, or start from a plan.
              </p>
            ) : (
              <ol
                aria-label="On the menu"
                data-testid="menu-drinks"
                className="m-0 flex list-none flex-col p-0"
              >
                {drinks.map((drink, index) => (
                  <li
                    key={drink.slug}
                    className="flex items-center gap-1 border-t border-border py-1.5"
                  >
                    <span className="flex min-w-0 grow flex-col">
                      <Link
                        href={`/recipe/${drink.slug}`}
                        className="font-medium hover:text-primary"
                      >
                        {drink.name}
                      </Link>
                      {drink.zeroProof && (
                        <span className="text-sm text-muted-foreground">
                          Zero-proof
                        </span>
                      )}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-10"
                      disabled={index === 0}
                      aria-label={`Move ${drink.name} up`}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-10"
                      disabled={index === drinks.length - 1}
                      aria-label={`Move ${drink.name} down`}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-10"
                      aria-label={`Take ${drink.name} off`}
                      onClick={() =>
                        setDrinks(slugs.filter((slug) => slug !== drink.slug))
                      }
                    >
                      <X aria-hidden />
                    </Button>
                  </li>
                ))}
              </ol>
            )}
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${ids}-also`} className="text-sm font-medium">
                Also on offer
              </label>
              <Input
                id={`${ids}-also`}
                value={draft.also}
                maxLength={MENU_ALSO_LIMIT}
                onChange={(event) => change({ also: event.target.value })}
                placeholder="Beer, red wine, sparkling water"
                autoComplete="off"
                className="bg-card"
              />
            </div>
            {hasMenu && (
              <Button
                type="button"
                variant="ghost"
                className="self-start"
                onClick={() => keep(undefined)}
              >
                Start over
              </Button>
            )}
          </section>
          <section
            aria-labelledby={`${ids}-add`}
            className="flex flex-col gap-4"
          >
            <h2
              id={`${ids}-add`}
              className="m-0 font-display text-xl font-semibold"
            >
              Add drinks
            </h2>
            {data.plans.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${ids}-plan`} className="text-sm font-medium">
                  From a plan or collection
                </label>
                <select
                  id={`${ids}-plan`}
                  value=""
                  onChange={(event) => {
                    const plan = data.plans.find(
                      ({ slug }) => slug === event.target.value,
                    );
                    if (!plan) return;
                    setCopied(undefined);
                    keep({
                      ...draft,
                      title: draft.title.trim() ? draft.title : plan.name,
                      drinks: [...new Set([...slugs, ...plan.drinks])].slice(
                        0,
                        MENU_DRINK_LIMIT,
                      ),
                    });
                  }}
                  className="h-10 w-full rounded-md border border-input bg-card px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <option value="">Choose one to add its drinks</option>
                  {data.plans.map((plan) => (
                    <option key={plan.slug} value={plan.slug}>
                      {plan.name} ({plan.drinks.length})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <DrinkFinder
              drinks={data.drinks}
              chosen={chosen}
              full={drinks.length >= MENU_DRINK_LIMIT}
              onAdd={(slug) => setDrinks([...slugs, slug])}
            />
            {drinks.length >= MENU_DRINK_LIMIT && (
              <p className="m-0 text-sm text-muted-foreground" role="status">
                That&apos;s {MENU_DRINK_LIMIT}, as many as a code can hold and
                still scan easily.
              </p>
            )}
          </section>
        </div>

        <section
          aria-labelledby={`${ids}-code`}
          data-testid="menu-code"
          className="flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-card p-4 text-card-foreground sm:p-5 lg:sticky lg:top-20"
        >
          <h2
            id={`${ids}-code`}
            className="m-0 font-display text-xl font-semibold"
          >
            The code
          </h2>
          <PublicAddress
            address={address}
            setting={siteAddress}
            onChange={setOwnAddress}
          />
          {code && url && address ? (
            <>
              <QrImage
                code={code}
                label={`QR code for ${title}`}
                className="w-full max-w-80 self-center rounded-md"
              />
              {drinks.length > 0 && (
                <p
                  data-testid="menu-live"
                  data-kind={note.kind}
                  role="status"
                  className={
                    note.kind === "publish"
                      ? "m-0 text-sm font-medium text-destructive"
                      : "m-0 text-sm text-muted-foreground"
                  }
                >
                  {note.text}
                  {note.kind === "publish" && (
                    <>
                      {" "}
                      <Link href="/export" className="underline">
                        Settings › Export
                      </Link>
                    </>
                  )}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline">
                  <a href={url} target="_blank" rel="noreferrer">
                    <ExternalLink aria-hidden />
                    See it as a guest
                  </a>
                </Button>
                <Button type="button" variant="outline" onClick={copy}>
                  {copied === "yes" ? "Copied" : "Copy the link"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => window.print()}
                >
                  <Printer aria-hidden />
                  Print a card
                </Button>
              </div>
              {copied === "no" && (
                <p className="m-0 text-sm break-all" role="status">
                  This browser wouldn&apos;t copy it. The link is {url}
                </p>
              )}
            </>
          ) : (
            address && (
              <p className="m-0 text-sm text-muted-foreground">
                {url
                  ? "That's too much for one code. Take a few drinks off."
                  : "It shows up once there's something on the menu."}
              </p>
            )
          )}
        </section>
      </div>

      {/* The card for the bar: all that prints. */}
      {code && (
        <div
          aria-hidden
          data-testid="menu-card"
          className="hidden flex-col items-center gap-6 pt-8 text-center text-black print:flex"
        >
          <p className="m-0 font-display text-5xl font-bold">{title}</p>
          <QrImage code={code} label="" className="w-[9cm]" />
          <p className="m-0 text-xl">
            Scan to see what&apos;s in each one, and pick yours
          </p>
          <ul className="m-0 flex max-w-[15cm] list-none flex-wrap justify-center gap-x-5 gap-y-1 p-0 text-lg">
            {drinks.map((drink) => (
              <li key={drink.slug}>
                {drink.menuName}
                {drink.zeroProof && " (zero-proof)"}
              </li>
            ))}
          </ul>
          {draft.also.trim() && (
            <p className="m-0 text-lg">Also: {draft.also.trim()}</p>
          )}
        </div>
      )}
    </>
  );
}
