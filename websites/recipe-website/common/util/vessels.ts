/**
 * What a step says things go into: "large bowl", "food processor". Read from
 * its own words, to offer as a prep group's note, and to hold a model's note
 * to what the recipe says.
 */
import { fold } from "./fold";
import { stepPlainText } from "./stepPlainText";

const SIZE =
  "(?:extra[- ])?(?:large|medium|small|big)(?:[- ]sized)?|separate|second|another|clean|dry|chilled|heatproof|microwave-safe|oven-?(?:safe|proof)|deep|wide|shallow|heavy(?:-bottom(?:ed)?)?|non-?stick|cast[- ]iron|\\d+(?:[- ]by[- ]\\d+|[x×]\\d+)?[- ](?:inch|quart|cup|liter|litre)";
const KIND =
  "mixing|serving|salad|frying|saut[eé]|sheet|baking|roasting|loaf|cake|bundt|pie|springform|muffin|casserole|measuring|cocktail";
const VESSEL =
  "bowl|saucepan|pan|stockpot|pot|skillet|wok|dutch oven|jug|pitcher|jar|blender|food processor|stand mixer|mixer|dish|baking sheet|sheet|tray|plate|tin|ramekin|shaker|mixing glass|measuring cup|slow cooker|instant pot|pressure cooker|zip-?top bag|bag";

const PHRASE = new RegExp(
  `\\b(?:(bowl) of (?:a|an|the|your) (stand mixer|food processor|electric mixer|mixer)|((?:(?:${SIZE}),? ){0,3}(?:(?:${KIND}) )?(?:${VESSEL})))\\b`,
  "gi",
);
/** "sheet" and "dish" alone are as often something else. */
const NOT_ALONE = /^(?:sheet|dish|plate|tray|tin|jar|bag)$/;

/** The vessels `text` names, as it names them, each once and in order. */
export function vesselsIn(text: string): string[] {
  const found = [...stepPlainText(text).matchAll(PHRASE)]
    .map(([, bowl, machine, phrase]) =>
      (bowl ? `${machine} bowl` : phrase).toLowerCase().replace(/,/g, ""),
    )
    .filter((phrase) => !NOT_ALONE.test(phrase));
  return [...new Set(found)];
}

/** Words as two texts are compared: folded, plurals as singulars. */
export function plainWords(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => (word.length > 3 ? word.replace(/(?<!s)s$/, "") : word));
}
