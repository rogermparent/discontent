/**
 * How two amounts differ, in words, and a sentence's list of things.
 */

/** Closer than this is the same amount: cups are not that exact. */
export const SAME_RATIO = 0.14;

const about = (value: number) =>
  String(Number(value.toFixed(value < 10 ? 1 : 0)));

/** "twice as much", "20% more", "half as much"; none when much the same. */
export function ratioNote(ratio: number): string | undefined {
  if (!Number.isFinite(ratio) || ratio <= 0) return undefined;
  if (Math.max(ratio, 1 / ratio) < 1 + SAME_RATIO) return undefined;
  if (ratio > 2.2) return `${about(ratio)}× as much`;
  if (ratio > 1.85) return "twice as much";
  if (ratio > 1) return `${Math.round((ratio - 1) * 20) * 5}% more`;
  if (ratio >= 0.45 && ratio <= 0.55) return "half as much";
  return `${Math.max(5, Math.min(95, Math.round((1 - ratio) * 20) * 5))}% less`;
}

/** "a, b and c". */
export function listWords(words: readonly string[], joined = "and"): string {
  return words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} ${joined} ${words[words.length - 1]}`;
}
