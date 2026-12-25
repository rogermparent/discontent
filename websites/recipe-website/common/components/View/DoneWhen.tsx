import {
  DONE_SOURCE,
  doneWords,
  type DoneWhen as Done,
} from "../../util/doneTemps";

/**
 * "USDA says 165°F inside for chicken thighs.", under the step that cooks
 * them, with the chart a tap away. Nothing on a step that finishes no meat.
 * Printed too: a page on the counter is where it is needed.
 */
export function DoneWhen({ done }: { done: readonly Done[] | undefined }) {
  if (!done?.length) return null;
  return (
    <p
      data-testid="done-when"
      className="text-sm leading-6 text-muted-foreground"
    >
      {done.map(doneWords).join(" ")}{" "}
      <a
        href={DONE_SOURCE.href}
        className="underline underline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring print:hidden"
      >
        {DONE_SOURCE.name}
      </a>
    </p>
  );
}
