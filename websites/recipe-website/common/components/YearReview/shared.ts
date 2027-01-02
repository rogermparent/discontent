/** Where a year's look back lives. */
export const yearHref = (year: number) => `/year/${year}`;

export const yearTitle = (year: number) => `${year} in the kitchen`;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** 0 → "January". */
export const monthName = (month: number) => MONTHS[month];

/** "1 recipe", "1,204 recipes". */
export function counted(
  count: number,
  one: string,
  many: string = `${one}s`,
): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

/** "a", "a and b", "a, b and c". */
export function sentenceList(parts: readonly string[]): string {
  if (parts.length < 2) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** `2026`, or `undefined` for anything that is not four digits. */
export function parseYear(param: string): number | undefined {
  return /^[1-9]\d{3}$/.test(param) ? Number(param) : undefined;
}
