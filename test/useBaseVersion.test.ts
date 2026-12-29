// Which version an edit form left open sends with its save.

import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useBaseVersion } from "@discontent/cms/hooks/useBaseVersion";

describe("useBaseVersion", () => {
  it("keeps the opened version until a refusal names a newer one", () => {
    const { result, rerender } = renderHook(
      ({ version, state }) => useBaseVersion(version, state),
      {
        initialProps: {
          version: "v1",
          state: {} as { changed?: { version: string } },
        },
      },
    );
    expect(result.current).toBe("v1");
    /* A refresh hands the open form newer props, never newer fields. */
    rerender({ version: "v2", state: {} });
    expect(result.current).toBe("v1");
    rerender({ version: "v2", state: { changed: { version: "v3" } } });
    expect(result.current).toBe("v3");
    /* Refused for something else next: still what was chosen. */
    rerender({ version: "v2", state: {} });
    expect(result.current).toBe("v3");
  });
});
