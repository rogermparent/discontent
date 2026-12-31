/**
 * The two writes only an intent's code holds (`CURATOR_ONLY_WRITES`), over
 * their curation seats: held on a run, run on a person's Save
 * (`heldCallTools`).
 */
import type { CurationContext } from "../../curation/context";
import { CurationError } from "../../curation/errors";
import {
  createShoppingListFrom,
  replaceShopping,
} from "../../curation/shopping";
import { HELD_NOTE } from "../held";
import type { AgentTool } from "../types";
import { CURATOR_ONLY_WRITES, type CuratorOnlyWrite } from "./names";
import { toolError } from "./schema";

const WRITES: Readonly<
  Record<
    CuratorOnlyWrite,
    {
      description: string;
      run: (ctx: CurationContext, input: unknown) => Promise<unknown>;
    }
  >
> = {
  shopping_replace: {
    description:
      "Put recipes, plans and typed lines in place of everything on a shopping list, one commit.",
    run: replaceShopping,
  },
  shopping_list_new: {
    description:
      "Make a new shopping list of recipes, plans and typed lines, one commit.",
    run: createShoppingListFrom,
  },
};

export function curatorOnlyTools(
  ctx: CurationContext,
  { hold = false }: { hold?: boolean } = {},
): AgentTool[] {
  return CURATOR_ONLY_WRITES.map((name) => ({
    name,
    description: WRITES[name].description,
    inputSchema: { type: "object" },
    async run(input, { signal }) {
      if (signal.aborted) return toolError("cancelled", "The run was stopped");
      if (hold) return { held: true, note: HELD_NOTE };
      try {
        return await WRITES[name].run(ctx, input);
      } catch (error) {
        if (error instanceof CurationError) {
          return toolError(error.code, error.message);
        }
        throw error;
      }
    },
  }));
}
