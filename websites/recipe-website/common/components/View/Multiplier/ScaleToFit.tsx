"use client";

import { useId, useState, type ReactNode } from "react";
import type Fraction from "fraction.js";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@discontent/component-library/components/ui/sheet";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@discontent/component-library/components/ui/tabs";
import { cn } from "@discontent/component-library/lib/utils";
import {
  amountText,
  fitHave,
  haveUnits,
  typedAmount,
  unitText,
} from "../../../util/haveScale";
import {
  COMMON_PANS,
  fitPan,
  readPan,
  type Pan,
  type PanShape,
} from "../../../util/pans";
import { formatScale } from "../../../util/scale";
import type { ScaleHelp } from "../../../util/scaleHelp";
import { useChoices } from "../Choices";
import { useMultiplier, useScaleHelp } from "./Provider";

type Tab = "pan" | "have";
type Side = "theirs" | "yours";

/** What was picked for one side: a pan, or what is typed for another size. */
interface Picked {
  pan?: Pan;
  /** Open for typing; what was typed. */
  typed?: string;
}

/** The button and its sheet; nothing on a drink, or with nothing to scale. */
export function ScaleToFit({ big = false }: { big?: boolean }) {
  const help = useScaleHelp();
  return help ? <FitSheet help={help} big={big} /> : null;
}

/**
 * The scaler's help: which scale fits the pan on hand, or the amount of one
 * ingredient there is. It only ever sets the scale. The times and the oven's
 * heat stay the recipe's, and the panel says so.
 */
function FitSheet({ help, big }: { help: ScaleHelp; big: boolean }) {
  const { pans, food } = help;
  const [open, setOpen] = useState(false);
  const knowsPan = pans.pan !== undefined || pans.candidates.length > 0;
  const [tab, setTab] = useState<Tab>(knowsPan ? "pan" : "have");
  const [, setMultiplier] = useMultiplier();
  const use = (scale: Fraction) => {
    setMultiplier(scale.toFraction(true));
    setOpen(false);
  };
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={big ? "h-11" : "touch-tall"}
        >
          {knowsPan ? "My pan" : "What I have"}
        </Button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        data-testid="scale-to-fit"
        className="max-h-[90dvh] gap-0 overflow-y-auto rounded-t-xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:mx-auto sm:max-w-md sm:border-x print:hidden"
      >
        <SheetTitle className="pr-8 text-lg">Scale to fit</SheetTitle>
        <SheetDescription className="sr-only">
          Find the scale for your pan, or for how much of one ingredient you
          have.
        </SheetDescription>
        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as Tab)}
          className="mt-3 gap-4"
        >
          <TabsList className="h-11 w-full">
            <TabsTrigger value="pan">My pan</TabsTrigger>
            <TabsTrigger value="have">What I have</TabsTrigger>
          </TabsList>
          <TabsContent value="pan">
            <PanTab pans={pans} food={food} use={use} />
          </TabsContent>
          <TabsContent value="have">
            <HaveTab lines={help.lines} use={use} />
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}

/** The scale found, what it means, and the button that sets it. */
function Answer({
  scale,
  children,
  use,
}: {
  scale: Fraction;
  children: ReactNode;
  use: (scale: Fraction) => void;
}) {
  const label = formatScale(scale);
  return (
    <>
      <div
        role="status"
        data-testid="scale-answer"
        className="flex flex-col gap-1.5 rounded-lg bg-muted px-4 py-3 text-foreground"
      >
        <p className="text-xl font-semibold">Make {label}</p>
        {children}
      </div>
      <Button
        type="button"
        size="lg"
        className="h-11 w-full"
        onClick={() => use(scale)}
      >
        Use {label}
      </Button>
    </>
  );
}

const noteClassName = "text-sm font-medium text-warning";

function PanTab({
  pans,
  food,
  use,
}: {
  pans: ScaleHelp["pans"];
  food: string;
  use: (scale: Fraction) => void;
}) {
  const [picked, setPicked] = useState<Record<Side, Picked>>({
    theirs: pans.pan ? { pan: pans.pan } : {},
    yours: {},
  });
  const [side, setSide] = useState<Side>(pans.pan ? "yours" : "theirs");
  const typedId = useId();
  const { theirs, yours } = picked;

  const pick = (next: Picked) => setPicked({ ...picked, [side]: next });
  const choose = (pan: Pan) => {
    pick({ pan });
    /* The recipe's was the question; now yours is. */
    if (side === "theirs" && !yours.pan) setSide("yours");
  };
  const current = picked[side];
  const typing = current.typed !== undefined;
  /* What the recipe names comes first when asking which it is. */
  const chips = [
    ...(side === "theirs"
      ? [...(pans.pan ? [pans.pan] : []), ...pans.candidates].map((pan) => ({
          chip: pan.label,
          pan,
        }))
      : []),
    ...COMMON_PANS,
  ].filter(
    ({ pan }, at, all) =>
      all.findIndex((each) => each.pan.label === pan.label) === at,
  );
  const fit =
    theirs.pan && yours.pan ? fitPan(theirs.pan, yours.pan, food) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <div
        role="group"
        aria-label="Pans"
        className="grid grid-cols-2 gap-3 text-center"
      >
        <PanTile
          title="The recipe’s"
          pan={theirs.pan}
          active={side === "theirs"}
          onClick={() => setSide("theirs")}
        />
        <PanTile
          title="Yours"
          pan={yours.pan}
          active={side === "yours"}
          onClick={() => setSide("yours")}
        />
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {side === "yours"
            ? "Which pan do you have?"
            : pans.pan
              ? "Which pan is the recipe for?"
              : pans.candidates.length > 0
                ? "The recipe names more than one pan. Which is it for?"
                : "The recipe doesn’t say which pan. Which would it fill?"}
        </p>
        <div
          role="group"
          aria-label={side === "yours" ? "Your pan" : "The recipe’s pan"}
          className="flex flex-wrap gap-2"
        >
          {chips.map(({ chip, pan }) => (
            <PanChip
              key={chip}
              pressed={!typing && current.pan?.label === pan.label}
              onClick={() => choose(pan)}
            >
              {chip}
            </PanChip>
          ))}
          <PanChip
            pressed={typing}
            onClick={() => pick({ typed: current.typed ?? "" })}
          >
            Another size
          </PanChip>
        </div>
        {typing && (
          <div className="flex flex-col gap-1">
            <label htmlFor={typedId} className="text-sm font-medium">
              Its size, in inches or cm
            </label>
            <Input
              id={typedId}
              value={current.typed}
              autoComplete="off"
              placeholder="11 × 7, or 10 inch round"
              className="h-11"
              onChange={(event) =>
                pick({
                  typed: event.target.value,
                  pan: readPan(event.target.value),
                })
              }
            />
            {current.typed?.trim() && !current.pan && (
              <p className="text-sm text-muted-foreground">
                Try it like 11 × 7, 10 inch round or 8½ × 4½ loaf.
              </p>
            )}
          </div>
        )}
      </div>
      {fit && (
        <Answer scale={fit.scale} use={use}>
          {theirs.pan?.label === yours.pan?.label ? (
            <p className="text-sm">That’s the recipe’s own pan.</p>
          ) : (
            <>
              <p className="text-sm">
                {fit.sits}
                {fit.lower &&
                  " Its sides may be lower, so stop half an inch from the rim."}
              </p>
              <p className={noteClassName}>
                Baking time isn’t changed. Start checking early.
              </p>
            </>
          )}
        </Answer>
      )}
    </div>
  );
}

function PanChip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "min-h-11 rounded-full border px-4 text-sm font-medium transition-colors",
        pressed
          ? "border-primary bg-primary text-primary-foreground"
          : "border-input bg-card text-foreground hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}

/** One of the two pans; pressing it is choosing it from the chips below. */
function PanTile({
  title,
  pan,
  active,
  onClick,
}: {
  title: string;
  pan?: Pan;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex min-w-0 flex-col items-center gap-1.5 rounded-lg border p-3 transition-colors",
        active ? "border-primary" : "border-border hover:border-input",
      )}
    >
      <span className="text-xs text-muted-foreground">{title}</span>
      <PanDrawing shape={pan?.shape} />
      <span className="text-sm font-semibold">{pan?.label ?? "Choose"}</span>
    </button>
  );
}

const OUTLINE: Record<PanShape, string> = {
  round: "size-12 rounded-full",
  springform: "size-12 rounded-full",
  pie: "size-12 rounded-full border-double border-4",
  skillet: "size-12 rounded-full",
  bundt: "size-12 rounded-full",
  square: "size-12 rounded-md",
  rectangle: "h-12 w-16 rounded-md",
  loaf: "h-8 w-16 rounded-md",
  muffin: "",
};

/** The pan from above, roughly. */
function PanDrawing({ shape }: { shape?: PanShape }) {
  if (shape === "muffin") {
    return (
      <span aria-hidden className="grid h-12 grid-cols-3 content-center gap-1">
        {Array.from({ length: 6 }, (_, i) => (
          <span
            key={i}
            className="size-4 rounded-full border-2 border-primary bg-primary/15"
          />
        ))}
      </span>
    );
  }
  return (
    <span aria-hidden className="flex h-12 items-center">
      <span
        className={cn(
          "flex items-center justify-center border-2",
          shape
            ? `border-primary bg-primary/15 ${OUTLINE[shape]}`
            : "size-12 rounded-md border-dashed border-input",
        )}
      >
        {shape === "bundt" && (
          <span className="size-3 rounded-full border-2 border-primary bg-background" />
        )}
      </span>
    </span>
  );
}

const fieldClassName =
  "h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-base";

function HaveTab({
  lines,
  use,
}: {
  lines: ScaleHelp["lines"];
  use: (scale: Fraction) => void;
}) {
  const ids = { line: useId(), amount: useId(), unit: useId() };
  /* 45e: only the lines of the alternative being made. */
  const shown = useChoices()?.path.lines;
  const offered = lines.filter(({ line }) => shown?.[line] !== false);
  /* A weight first: meat is what there is a pound and a half of. */
  const [chosen, setChosen] = useState<number>();
  const line =
    offered.find((each) => each.line === chosen) ??
    offered.find((each) => each.kind === "weight") ??
    offered[0];
  const [typed, setTyped] = useState("");
  const [pickedUnit, setPickedUnit] = useState<string>();
  if (!line) {
    return (
      <p className="text-sm text-muted-foreground">
        No ingredient here has an amount to scale by.
      </p>
    );
  }
  const units = haveUnits(line);
  const unit =
    pickedUnit !== undefined && units.includes(pickedUnit)
      ? pickedUnit
      : units[0];
  const qty = typedAmount(typed);
  const fit = qty ? fitHave(line, qty, unit) : undefined;
  const say = (value: number) =>
    `${amountText(value)} ${unitText(unit, value)}`.trim();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.line} className="text-sm font-medium">
          Ingredient
        </label>
        <select
          id={ids.line}
          value={line.line}
          onChange={(event) => setChosen(Number(event.target.value))}
          className={cn(fieldClassName, "truncate")}
        >
          {offered.map((each) => (
            <option key={each.line} value={each.line}>
              {each.text}
            </option>
          ))}
        </select>
      </div>
      <div className="flex gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <label htmlFor={ids.amount} className="text-sm font-medium">
            How much you have
          </label>
          <Input
            id={ids.amount}
            value={typed}
            autoComplete="off"
            placeholder={amountText(line.qty)}
            className="h-11 text-base"
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
        {units.length > 1 ? (
          <div className="flex w-28 flex-col gap-1">
            <label htmlFor={ids.unit} className="text-sm font-medium">
              Unit
            </label>
            <select
              id={ids.unit}
              value={unit}
              onChange={(event) => setPickedUnit(event.target.value)}
              className={fieldClassName}
            >
              {units.map((each) => (
                <option key={each} value={each}>
                  {unitText(each, 2)}
                </option>
              ))}
            </select>
          </div>
        ) : (
          unit && (
            <p className="self-end pb-2.5 text-base">{unitText(unit, 2)}</p>
          )
        )}
      </div>
      {typed.trim() !== "" &&
        !fit &&
        (qty ? (
          <p role="status" className="text-sm text-muted-foreground">
            That’s less than an eighth of what the recipe asks for.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Try a number, like 1½ or 1.5.
          </p>
        ))}
      {fit && (
        <Answer scale={fit.scale} use={use}>
          <p className="text-sm">
            {fit.short
              ? `It takes ${say(fit.uses)}, a touch more than you have.`
              : fit.left
                ? `It takes ${say(fit.uses)}, with ${say(fit.left)} left over.`
                : "It takes all of it."}{" "}
            Everything else follows.
          </p>
          {!fit.scale.equals(1) && (
            <p className={noteClassName}>
              Cooking times aren’t changed.{" "}
              {fit.scale.compare(1) < 0
                ? "Start checking early."
                : "A bigger batch can take longer."}
            </p>
          )}
        </Answer>
      )}
    </div>
  );
}
