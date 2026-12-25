import { Changes } from "./Changes";

/** One part of a thing that differs between two versions of it. */
export interface PartChange {
  key: string;
  label: string;
  before: string[];
  after: string[];
}

/** "Ingredients, steps and photo". */
function listed(labels: readonly string[]): string {
  const words = labels.map((label, index) =>
    index === 0 ? label : label.toLowerCase(),
  );
  return words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** "Name and content changed", which opens to each before and after. */
export function ChangeList({ changes }: { changes: readonly PartChange[] }) {
  return (
    <details>
      <summary className="flex min-h-10 cursor-pointer items-center text-sm">
        <span>{listed(changes.map(({ label }) => label))} changed</span>
      </summary>
      <ul className="flex flex-col gap-3 pt-1">
        {changes.map((change) => (
          <li key={change.key} className="flex flex-col gap-1">
            <p className="text-sm font-semibold">{change.label}</p>
            <Changes before={change.before} after={change.after} />
          </li>
        ))}
      </ul>
    </details>
  );
}
