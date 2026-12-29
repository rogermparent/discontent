/* eslint-disable @next/next/no-img-element */
"use client";

import {
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  FileTextIcon,
  GlobeIcon,
  HouseIcon,
  PrinterIcon,
  SendIcon,
} from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@discontent/component-library/components/ui/sheet";
import { cn } from "@discontent/component-library/lib/utils";
import type { InstructionEntry } from "../../../controller/types";
import {
  formatPickParam,
  pathIngredients,
  pathTimes,
  PICK_PARAM,
} from "../../../util/alternatives";
import { drinkCount, drinkCountLabel } from "../../../util/drinkCount";
import { FILL_PARAM, formatFillParams } from "../../../util/fills";
import { recipeAsText, type TextRecipe } from "../../../util/recipeAsText";
import { recipeLink } from "../../../util/recipeLink";
import { formatScale } from "../../../util/scale";
import { useChoices, useFillStep } from "../Choices";
import { useDrinkBase, useMultiplier } from "../Multiplier/Provider";
import { useUnits } from "../Units";
import {
  EDITOR_LINK,
  editorLinkNote,
  OlderCopy,
  PUBLIC_LINK,
  publicLinkNote,
} from "./linkWords";
import { useLinkState, type PublicSite } from "./useLinkState";

export type { PublicSite };

interface SendRecipeProps {
  slug: string;
  recipe: TextRecipe;
  /** What a link's preview says under the name (`recipeShareText`). */
  about: string;
  /** The page's own photo, so the preview costs no other download. */
  photo?: ComponentProps<"img">;
  site?: PublicSite;
}

/**
 * On paper only, under the recipe's name: whose amounts these are, when they
 * aren't one batch's. The scaler that says so on screen isn't printed.
 */
export function PrintedSize() {
  const [{ multiplier }] = useMultiplier();
  const drinkBase = useDrinkBase();
  const { mode } = useUnits();
  /* Parts are a ratio: no scale is in them. */
  if (!multiplier || multiplier.equals(1) || mode === "parts") return null;
  return (
    <p data-testid="printed-size" className="mb-2 hidden text-sm print:block">
      {drinkBase === undefined
        ? `Made at ${formatScale(multiplier)}: the amounts are for ${formatScale(multiplier)} the recipe. The times are the recipe’s own.`
        : `Amounts for ${drinkCountLabel(drinkCount(drinkBase, multiplier))}.`}
    </p>
  );
}

/** The button beside the bookmark, and its sheet. */
export function SendRecipe(props: SendRecipeProps) {
  const [open, setOpen] = useState(false);
  /* Printed once the sheet has gone, so the page alone is on the paper. */
  const printNext = useRef(false);
  const print = () => {
    printNext.current = true;
    setOpen(false);
  };
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="touch-tall text-muted-foreground hover:text-primary"
          title="Send or print this recipe"
          aria-label="Send or print this recipe"
        >
          <SendIcon aria-hidden className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        data-testid="send-recipe"
        onCloseAutoFocus={() => {
          if (!printNext.current) return;
          printNext.current = false;
          window.print();
        }}
        className="max-h-[90dvh] gap-0 overflow-y-auto rounded-t-xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:mx-auto sm:max-w-md sm:border-x print:hidden"
      >
        <SheetTitle className="pr-8 text-lg">
          Send or print this recipe
        </SheetTitle>
        <SheetDescription className="sr-only">
          Send a link to it, or the whole recipe as text, or print it.
        </SheetDescription>
        <SendForm {...props} onPrint={print} />
      </SheetContent>
    </Sheet>
  );
}

/** What can be sent: a link to either site, or the words. */
type Choice = "public" | "editor" | "text";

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
      link: (address: string) => recipeLink(address, slug, query),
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

function SendForm({
  slug,
  recipe,
  about,
  photo,
  site,
  onPrint,
}: SendRecipeProps & { onPrint: () => void }) {
  const { text, scale, link } = useOnScreen({ slug, recipe });
  const publicLink = useLinkState(slug, site);
  const { address, state } = publicLink;
  const [picked, setPicked] = useState<Choice>();
  const [said, setSaid] = useState("");
  const name = useId();

  /* The sheet's insides are only ever drawn in a browser. */
  const editor = site?.owner
    ? (site.editor ?? window.location.origin)
    : undefined;
  const canLink = state === "live" || state === "asking";
  /* The editor's link is never picked for them: few people can open it. */
  const first = canLink ? "public" : "text";
  const what = picked === "public" && !canLink ? first : (picked ?? first);
  const waiting = what === "public" && state === "asking";
  const to = what === "public" ? address : what === "editor" ? editor : "";
  const url = to && link(to);
  const at = scale ? ` at ${scale}` : "";
  const opens = scale ? ` Opens${at}.` : "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url || text);
      setSaid(url ? "Link copied" : "Recipe copied");
    } catch {
      /* No clipboard on a plain http address, say. */
      setSaid(
        url
          ? `This browser would not copy it. The link is ${url}`
          : "This browser would not copy it. Select the text above instead.",
      );
    }
  };
  const canShare = typeof navigator.share === "function";
  const send = async () => {
    try {
      await navigator.share(
        url ? { title: recipe.name, url } : { title: recipe.name, text },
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
            icon={<GlobeIcon aria-hidden className="size-5" />}
            label={site?.here ? "A link" : PUBLIC_LINK}
            note={
              site?.here ? (
                `Opens this page${at}${photo ? ", with the photo" : ""}`
              ) : (
                <>
                  {publicLinkNote(publicLink)}
                  {state === "live" && opens}
                </>
              )
            }
            checked={what === "public"}
            disabled={!canLink}
            onPick={() => setPicked("public")}
          />
        )}
        {editor && (
          <Option
            name={name}
            icon={<HouseIcon aria-hidden className="size-5" />}
            label={EDITOR_LINK}
            note={editorLinkNote(editor) + opens}
            checked={what === "editor"}
            onPick={() => setPicked("editor")}
          />
        )}
        <Option
          name={name}
          icon={<FileTextIcon aria-hidden className="size-5" />}
          label="The recipe as text"
          note={`At the amounts on your screen${scale ? `, ${scale}` : ""}`}
          checked={what === "text"}
          onPick={() => setPicked("text")}
        />
      </fieldset>
      {what === "public" && publicLink.copy === "older" && (
        <OlderCopy builtAt={publicLink.builtAt} />
      )}
      {url ? (
        <div
          data-testid="send-preview"
          className="flex flex-col gap-1 overflow-hidden rounded-xl bg-muted p-3 text-foreground"
        >
          {/* A chat app can't reach the editor for a picture of it. */}
          {photo && what === "public" && (
            <img
              {...photo}
              alt=""
              className="mb-1 aspect-[2/1] w-full rounded-md object-cover"
            />
          )}
          <p className="font-semibold">{recipe.name}</p>
          {about && what === "public" && <p className="text-sm">{about}</p>}
          <p className="text-sm break-all text-muted-foreground">
            {url.replace(/^https?:\/\//, "")}
          </p>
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
        <Button
          type="button"
          variant="outline"
          className="h-11"
          onClick={onPrint}
        >
          <PrinterIcon aria-hidden />
          {scale ? `Print at ${scale}` : "Print"}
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
