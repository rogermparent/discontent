import { updateSpace } from "@discontent/cms/store/indexes";
import type { IndexStore } from "@discontent/cms/store/types";

/** Read a count and write one more: lost if anyone writes in between. */
export function addOne(index: IndexStore): Promise<void> {
  return updateSpace(index, "counts", async () => {
    const n = (await index.get<number>("counts", ["n"])) ?? 0;
    /* A turn of the event loop, so writers do meet. */
    await new Promise((resolve) => setImmediate(resolve));
    return { ops: [{ put: ["n"], value: n + 1 }], result: undefined };
  });
}
