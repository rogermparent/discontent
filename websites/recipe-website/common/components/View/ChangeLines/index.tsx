"use client";

/*
 * "Change a line" on the recipe page and in the cook view
 * (`docs/change-a-line.md`): pressed, every ingredient and step gets a pencil,
 * and a pencil opens the sheet over its line. The editor puts the provider
 * round the page for a signed-in owner while it answers
 * (`src/changeLine/LineChanges.tsx`); anywhere else there is none, and nothing
 * here draws anything.
 */
import {
  createContext,
  useContext,
  type ComponentProps,
  type ReactNode,
} from "react";
import Link from "next/link";
import { Check, Pencil } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import type { HeldLine, LinePlace } from "../../../util/changeLine";
import { stepPlainText } from "../../../util/stepPlainText";

/** A line on the page: what the recipe stores there, and whose tick it has. */
export interface PageLine extends HeldLine {
  about: string;
  /** Its name among the ticks (`ingredientTicks`, `stepTicks`). */
  tick: string;
  /** A step's number on the page. */
  number?: number;
}

export interface ChangeLines {
  /** The pencils are out. */
  on: boolean;
  setOn: (on: boolean) => void;
  change: (line: PageLine) => void;
  /** Whether this line, as it stands, was changed on this visit. */
  isChanged: (line: HeldLine) => boolean;
  /** The recipe's earlier versions. */
  history: string;
}

const Context = createContext<ChangeLines | undefined>(undefined);
export const ChangeLinesProvider = Context.Provider;

export const samePlace = (a: LinePlace, b: LinePlace): boolean =>
  a.part === "step"
    ? b.part === "step" && a.entry === b.entry && a.step === b.step
    : b.part === "ingredient" && a.index === b.index;

/** Puts the pencils out, and away again. */
export function ChangeLinesToggle({
  big = false,
  className,
}: {
  /** 44px tall, for the cook view. */
  big?: boolean;
  className?: string;
}) {
  const lines = useContext(Context);
  if (!lines) return null;
  const { on, setOn } = lines;
  return (
    <div data-change-lines className={cn("print:hidden", className)}>
      <Button
        type="button"
        size={big ? "default" : "sm"}
        variant={on ? "secondary" : "ghost"}
        className={cn("touch-tall", big && "h-11")}
        onClick={() => setOn(!on)}
      >
        {on ? <Check aria-hidden="true" /> : <Pencil aria-hidden="true" />}
        {on ? "Done changing" : "Change a line"}
      </Button>
    </div>
  );
}

function PencilButton({
  line,
  words,
  className,
}: {
  line: PageLine;
  words?: string;
  className?: string;
}) {
  const lines = useContext(Context);
  if (!lines?.on) return null;
  return (
    <Button
      type="button"
      variant="outline"
      data-testid="change-line-button"
      className={cn(words ? "h-11" : "size-10 p-0", "print:hidden", className)}
      aria-label={
        words
          ? undefined
          : line.number === undefined
            ? `Change ${stepPlainText(line.stored)}`
            : `Change step ${line.number}`
      }
      onClick={() => lines.change(line)}
    >
      <Pencil aria-hidden="true" />
      {words}
    </Button>
  );
}

/** A list's `<li>` whose line can be changed: its pencil at the end. */
export function ChangeableItem({
  line,
  className,
  children,
  ...rest
}: ComponentProps<"li"> & {
  /** None: a line with no place in the stored recipe. */
  line: PageLine | undefined;
  children: ReactNode;
}) {
  const on = useContext(Context)?.on && line;
  return (
    <li
      {...rest}
      className={cn(className, on && "relative pr-12 sm:pr-12") || undefined}
    >
      {children}
      {on && (
        <PencilButton line={line} className="absolute top-0.5 right-0.5" />
      )}
    </li>
  );
}

/** The cook view's one step, with room for words. */
export function ChangeStepButton({ line }: { line: PageLine }) {
  return (
    <PencilButton line={line} words="Change this step" className="self-start" />
  );
}

/** Under a line changed on this visit, with the way to how it was. */
export function ChangedByYou({
  line,
  link = true,
  className,
}: {
  line: HeldLine;
  /** With the way to the recipe's history: not from the cook view. */
  link?: boolean;
  className?: string;
}) {
  const lines = useContext(Context);
  if (!lines?.isChanged(line)) return null;
  return (
    <p
      data-testid="line-changed"
      className={cn("text-sm text-muted-foreground print:hidden", className)}
    >
      Changed by you
      {link && (
        <>
          {" · "}
          <Link
            href={lines.history}
            className="inline-flex min-h-6 items-center underline underline-offset-2 hover:text-foreground"
          >
            History
          </Link>
        </>
      )}
    </p>
  );
}
