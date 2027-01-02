// What another screen has just done to the shopping list, in words
// (`docs/shopping-live.md`).
import { describe, expect, it } from "vitest";
import { saidElsewhere } from "../websites/recipe-website/common/util/shoppingElsewhere";

const line = (id: string, checked = false) => ({
  id,
  text: id,
  ...(checked ? { checked } : {}),
});

describe("saidElsewhere", () => {
  it("names what was ticked, two and then how many more", () => {
    const shown = ["lemons", "cream", "rice", "eggs"].map((id) => line(id));
    expect(
      saidElsewhere(shown, [line("lemons", true), ...shown.slice(1)]),
    ).toBe("Just ticked elsewhere: lemons");
    expect(
      saidElsewhere(shown, [
        line("lemons", true),
        line("cream", true),
        ...shown.slice(2),
      ]),
    ).toBe("Just ticked elsewhere: lemons and cream");
    expect(
      saidElsewhere(
        shown,
        shown.map(({ id }) => line(id, true)),
      ),
    ).toBe("Just ticked elsewhere: lemons, cream and 2 more");
  });

  it("says what was added or unticked when nothing was ticked", () => {
    expect(
      saidElsewhere([line("rice", true)], [line("rice"), line("eggs")]),
    ).toBe("Just added elsewhere: eggs");
    expect(saidElsewhere([line("rice", true)], [line("rice")])).toBe(
      "Just unticked elsewhere: rice",
    );
  });

  it("says nothing of a list that reads the same, or of lines gone", () => {
    expect(saidElsewhere([line("rice")], [line("rice")])).toBeUndefined();
    expect(
      saidElsewhere([line("rice"), line("eggs")], [line("rice")]),
    ).toBeUndefined();
  });
});
