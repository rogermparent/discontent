import { AVOID_CAVEAT, avoidLine, type AvoidReading } from "../../util/avoid";

/**
 * What a dish's words say about what a guest avoids, and right under it that
 * the reading can miss things. The one way a page shows an answer from
 * `avoid.ts` (`test/avoid.test.ts` looks for any other), so no answer stands
 * without that line.
 *
 * For a server page: `avoid.ts` brings the whole word list with it.
 */
export function AvoidAnswer({
  readings,
}: {
  readings: readonly AvoidReading[];
}) {
  return (
    <div data-testid="avoid-answer">
      <ul className="list-disc pl-5">
        {readings.map((reading) => (
          <li key={reading.key} data-level={reading.level}>
            {avoidLine(reading)}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm font-semibold">{AVOID_CAVEAT}</p>
    </div>
  );
}
