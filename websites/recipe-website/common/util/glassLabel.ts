/**
 * A drink's glass as a sentence takes it: "collins" is a collins glass, "mug,
 * warmed" a mug. "" for what names no one glass ("glasses, filled 3/4 full").
 */
const NEEDS_GLASS =
  /^(?:chilled )?(?:collins|highball|lowball|rocks|martini|wine|cocktail|champagne|old[ -]fashioned|hurricane|pint|shot|nick (?:and|&) nora|margarita|cordial|beer|pilsner|irish coffee|sour)$/i;

export function glassLabel(glass: string | undefined): string {
  const text = (glass ?? "")
    .replace(/[,(].*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || /^(?:small )?glasses$/i.test(text)) return "";
  const label = NEEDS_GLASS.test(text) ? `${text} glass` : text;
  /* "Collins" to "collins", and "Irish coffee mug" as it is. */
  return /^(?:irish|moscow|nick|pilsner|copa)\b/i.test(label)
    ? label
    : label[0].toLocaleLowerCase("en") + label.slice(1);
}
