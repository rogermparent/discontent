import { proposeSlug } from "@discontent/cms/util/proposeSlug";

/**
 * A new recipe's slug, proposed from its name. Once saved it is the
 * recipe's identity and never derived again: an update keeps it
 * (`keepOrProposeSlug`) unless a different slug is typed.
 */
export default function createDefaultSlug({ name }: { name: string }) {
  return name ? proposeSlug(name) : "";
}
