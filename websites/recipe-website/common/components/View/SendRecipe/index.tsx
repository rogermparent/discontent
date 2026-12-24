/* eslint-disable @next/next/no-img-element */
"use client";

import Link from "next/link";
import {
  useEffect,
  useId,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { FileTextIcon, LinkIcon, SendIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@discontent/component-library/components/ui/sheet";
import { cn } from "@discontent/component-library/lib/utils";
import { readSiteAddress } from "../../../config/siteAddress";
import type { InstructionEntry } from "../../../controller/types";
import { publicAddress } from "../../../state/kinds";
import { useAppState } from "../../../state/useAppState";
import {
  formatPickParam,
  pathIngredients,
  pathTimes,
  PICK_PARAM,
} from "../../../util/alternatives";
import { drinkCount, drinkCountLabel } from "../../../util/drinkCount";
import { FILL_PARAM, formatFillParams } from "../../../util/fills";
import {
  askPublicRecipe,
  publicRecipeUrl,
  type PublicRecipeState,
} from "../../../util/publicRecipe";
import { recipeAsText, type TextRecipe } from "../../../util/recipeAsText";
import { formatScale } from "../../../util/scale";
import { useChoices, useFillStep } from "../Choices";
import { useDrinkBase, useMultiplier } from "../Multiplier/Provider";
import { useUnits } from "../Units";

/** Where the public site is, for a link anyone can open. */
export interface PublicSite {
  /** Its address, where one is set. */
  address?: string;
  /** This page is on it, so the recipe is there. */
  here?: boolean;
  /** The reader runs it: they can set the address, and publish. */
  owner?: boolean;
}

interface SendRecipeProps {
  slug: string;
  recipe: TextRecipe;
  /** What a link's preview says under the name (`recipeShareText`). */
  about: string;
  /** The page's own photo, so the preview costs no other download. */
  photo?: ComponentProps<"img">;
  site?: PublicSite;
}

/** The button beside the bookmark, and its sheet. */
export function SendRecipe(props: SendRecipeProps) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground hover:text-primary"
          title="Send this recipe"
          aria-label="Send this recipe"
        >
          <SendIcon aria-hidden className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        data-testid="send-recipe"
        className="max-h-[90dvh] gap-0 overflow-y-auto rounded-t-xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:mx-auto sm:max-w-md sm:border-x print:hidden"
      >
        <SheetTitle className="pr-8 text-lg">Send this recipe</SheetTitle>
        <SheetDescription className="sr-only">
          Send a link to it on the public site, or the whole recipe as text.
        </SheetDescription>
        <SendForm {...props} />
      </SheetContent>
    </Sheet>
  );
}

/** The recipe as it is on the screen: its scale, units, picks and fill-ins. */
function useOnScreen({
  slug,
  recipe,
}: Pick<SendRecipeProps, "slug" | "recipe">) {
  const [{ multiplier, input }] = useMultiplier();
  const { mode, base } = useUnits();
  const drinkBase = useDrinkBase();
  const context = useChoices();
  const fillStep = useFillStep();
  return useMemo(() => {
    const path = context?.path;
    const instructions = recipe.instructions.flatMap(
      (entry, i): InstructionEntry[] => {
        if (path?.entries[i] === false) return [];
        return "instructions" in entry
          ? [
              {
                ...entry,
                instructions: (entry.instructions ?? []).map((step) => ({
                  ...step,
                  text: fillStep(step.text),
                })),
              },
            ]
          : [{ ...entry, text: fillStep(entry.text) }];
      },
    );
    const text = recipeAsText(
      {
        ...recipe,
        recipeYield: path?.yield ?? recipe.recipeYield,
        times: pathTimes(recipe.times, path?.times),
        ingredients: pathIngredients(recipe.ingredients, path).filter(
          (_, i) => path?.lines[i] !== false,
        ),
        instructions,
      },
      { multiplier, mode, base },
      drinkBase === undefined || !(path?.yield ?? recipe.recipeYield)
        ? undefined
        : drinkCountLabel(drinkCount(drinkBase, multiplier)),
    );
    /* The page opens as it is here. */
    const query = new URLSearchParams();
    if (multiplier && input) query.set("scale", input.trim());
    const pick = context && formatPickParam(context.choices, context.picks);
    if (pick) query.set(PICK_PARAM, pick);
    for (const fill of formatFillParams(context?.fills)) {
      query.append(FILL_PARAM, fill);
    }
    return {
      text,
      scale: multiplier ? formatScale(multiplier) : undefined,
      link: (address: string) => publicRecipeUrl(address, slug, query),
    };
  }, [
    base,
    context,
    drinkBase,
    fillStep,
    input,
    mode,
    multiplier,
    recipe,
    slug,
  ]);
}

type LinkState = PublicRecipeState | "asking" | "unset";

/** Whether there is a page to link to: asked each time the sheet opens. */
function useLinkState(
  slug: string,
  site: PublicSite | undefined,
): { address?: string; state: LinkState } {
  const [own] = useAppState(publicAddress);
  /* A site built without its address is still where this page is. */
  const origin =
    site?.here && typeof window !== "undefined"
      ? readSiteAddress(window.location.origin)
      : undefined;
  const here = origin && "address" in origin ? origin.address : undefined;
  /* A device told of another address (`/drinks/menu`) is a mirror's owner's. */
  const address = (site?.owner ? own : undefined) ?? site?.address ?? here;
  const known: LinkState | undefined = !address
    ? "unset"
    : site?.here
      ? "live"
      : undefined;
  const [answer, setAnswer] = useState<{
    of: string;
    state: PublicRecipeState;
  }>();
  useEffect(() => {
    if (!address || known) return;
    let left = false;
    void askPublicRecipe(address, slug).then((state) => {
      if (!left) setAnswer({ of: address, state });
    });
    return () => {
      left = true;
    };
  }, [address, known, slug]);
  return {
    address,
    state: known ?? (answer?.of === address ? answer!.state : "asking"),
  };
}

function SendForm({ slug, recipe, about, photo, site }: SendRecipeProps) {
  const { text, scale, link } = useOnScreen({ slug, recipe });
  const { address, state } = useLinkState(slug, site);
  const [picked, setPicked] = useState<"link" | "text">();
  const [said, setSaid] = useState("");
  const name = useId();

  const canLink = state === "live" || state === "asking";
  const what = canLink ? (picked ?? "link") : "text";
  const waiting = what === "link" && state === "asking";
  const url = address && link(address);
  const at = scale ? `, ${scale}` : "";
  const linkNote: Record<LinkState, ReactNode> = {
    live: `Opens ${site?.here ? "this page" : "your public site"}${scale ? ` at ${scale}` : ""}${photo ? ", with the photo" : ""}`,
    asking: "Checking your public site…",
    missing: site?.owner
      ? "Not on your public site yet. Build and Deploy it first."
      : "Not on the public site yet.",
    unknown:
      "Couldn’t reach the public site to check it’s there. Close this and try again.",
    unset: (
      <>
        Needs your public site’s address, in{" "}
        <Link href="/export" className="underline underline-offset-2">
          Settings › Export
        </Link>
        .
      </>
    ),
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(what === "link" ? url! : text);
      setSaid(what === "link" ? "Link copied" : "Recipe copied");
    } catch {
      /* No clipboard on a plain http address, say. */
      setSaid(
        what === "link"
          ? `This browser would not copy it. The link is ${url}`
          : "This browser would not copy it. Select the text above instead.",
      );
    }
  };
  const canShare = typeof navigator.share === "function";
  const send = async () => {
    try {
      await navigator.share(
        what === "link"
          ? { title: recipe.name, url: url! }
          : { title: recipe.name, text },
      );
      setSaid("");
    } catch (error) {
      /* Closing the system's sheet is not a failure. */
      if ((error as Error | undefined)?.name === "AbortError") return;
      setSaid("This device would not open its share sheet. Copy works.");
    }
  };

  return (
    <div className="mt-3 flex flex-col gap-3">
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="sr-only">What to send</legend>
        {/* No address, and nobody here who could set one: text alone. */}
        {(state !== "unset" || site?.owner) && (
          <Option
            name={name}
            icon={<LinkIcon aria-hidden className="size-5" />}
            label="A link"
            note={linkNote[state]}
            checked={what === "link"}
            disabled={!canLink}
            onPick={() => setPicked("link")}
          />
        )}
        <Option
          name={name}
          icon={<FileTextIcon aria-hidden className="size-5" />}
          label="The recipe as text"
          note={`At the amounts on your screen${at}`}
          checked={what === "text"}
          onPick={() => setPicked("text")}
        />
      </fieldset>
      {what === "link" ? (
        <div
          data-testid="send-preview"
          className="flex flex-col gap-1 overflow-hidden rounded-xl bg-muted p-3 text-foreground"
        >
          {photo && (
            <img
              {...photo}
              alt=""
              className="mb-1 aspect-[2/1] w-full rounded-md object-cover"
            />
          )}
          <p className="font-semibold">{recipe.name}</p>
          {about && <p className="text-sm">{about}</p>}
        </div>
      ) : (
        <pre
          data-testid="send-preview"
          tabIndex={0}
          aria-label="The text"
          className="max-h-56 overflow-y-auto rounded-xl bg-muted p-3 font-sans text-sm break-words whitespace-pre-wrap text-foreground"
        >
          {text}
        </pre>
      )}
      <div className="flex gap-2">
        {canShare && (
          <Button
            type="button"
            className="h-11 flex-1"
            disabled={waiting}
            onClick={() => void send()}
          >
            <SendIcon aria-hidden />
            Send
          </Button>
        )}
        <Button
          type="button"
          variant={canShare ? "outline" : "default"}
          className={cn("h-11", !canShare && "flex-1")}
          disabled={waiting}
          onClick={() => void copy()}
        >
          Copy
        </Button>
      </div>
      <p
        role="status"
        className="min-h-5 text-sm break-words text-muted-foreground"
      >
        {said}
      </p>
    </div>
  );
}

function Option({
  name,
  icon,
  label,
  note,
  checked,
  disabled,
  onPick,
}: {
  name: string;
  icon: ReactNode;
  label: string;
  note: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onPick: () => void;
}) {
  const id = useId();
  return (
    <div
      className={cn(
        "relative flex min-h-14 items-center gap-3 rounded-lg border p-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
        checked ? "border-primary bg-primary/10" : "border-input",
      )}
    >
      <span className={checked ? "text-primary" : "text-muted-foreground"}>
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        {/* The whole card is the label's. */}
        <label
          htmlFor={id}
          className={cn(
            "font-semibold",
            disabled
              ? "text-muted-foreground"
              : "cursor-pointer after:absolute after:inset-0",
          )}
        >
          {label}
        </label>
        <span id={`${id}-note`} className="text-sm text-muted-foreground">
          {note}
        </span>
      </span>
      <input
        id={id}
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        aria-describedby={`${id}-note`}
        onChange={onPick}
        className="size-5 shrink-0 accent-primary outline-none"
      />
    </div>
  );
}
