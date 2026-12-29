/**
 * A colour for each person in a history, in the order they first saved
 * something, so nobody changes colour when somebody new joins in.
 */
const COLOURS = [
  {
    fill: "bg-blue-600 dark:bg-blue-400",
    stroke: "stroke-blue-600 dark:stroke-blue-400",
  },
  {
    fill: "bg-red-600 dark:bg-red-400",
    stroke: "stroke-red-600 dark:stroke-red-400",
  },
  {
    fill: "bg-emerald-700 dark:bg-emerald-400",
    stroke: "stroke-emerald-700 dark:stroke-emerald-400",
  },
  {
    fill: "bg-purple-600 dark:bg-purple-400",
    stroke: "stroke-purple-600 dark:stroke-purple-400",
  },
] as const;

export type PersonColour = (typeof COLOURS)[number];

export function personColours(
  saves: readonly { by: string }[],
): (name: string) => PersonColour {
  const names = [...new Set(saves.map(({ by }) => by))];
  return (name) => {
    const at = names.indexOf(name);
    return COLOURS[(at < 0 ? names.length : at) % COLOURS.length];
  };
}
