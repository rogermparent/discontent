// The cook schedule's strip: a step is as wide as its share of the time, so a
// short one beside a long rise shows no words. The list under the bar names
// every step, with its length and whether it is hands-on.

import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { TimelineStrip } from "recipe-website-common/components/TimelineStrip";

const rise = { name: "Rise", activeTime: false, defaultLength: 480 };
const shape = { name: "Shape", activeTime: true, defaultLength: 20 };
const bake = { name: "Bake", activeTime: false, defaultLength: 35 };

function strip(
  events: Parameters<typeof TimelineStrip>[0]["timeline"]["events"],
) {
  render(<TimelineStrip label="Timeline: Loaf" timeline={{ events }} />);
  return screen.getByRole("figure", { name: "Timeline: Loaf" });
}

describe("TimelineStrip", () => {
  it("names every step under the bar, in order, with its length", () => {
    const items = within(strip([rise, shape, bake])).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "Rise 8h",
      "Shape 20m hands-on",
      "Bake 35m",
    ]);
  });

  it("is read once: the list speaks for the bar", () => {
    const figure = strip([rise, shape]);
    const [bar, listed] = within(figure).getAllByText("Rise", { exact: false });
    expect(bar.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(listed.closest('[aria-hidden="true"]')).toBeNull();
  });

  it("keeps the list off the printout", () => {
    expect(within(strip([rise, shape])).getByRole("list")).toHaveClass(
      "print:hidden",
    );
  });

  it("has no list for a single step, whose name fills the bar", () => {
    const figure = strip([rise]);
    expect(within(figure).queryByRole("list")).toBeNull();
    expect(
      within(figure).getByText("Rise").closest("[aria-hidden]"),
    ).toBeNull();
  });

  it("still names a step with no name or no length", () => {
    const items = within(
      strip([rise, { activeTime: false } as unknown as typeof rise]),
    ).getAllByRole("listitem");
    expect(items[1].textContent).toBe("Step 0m");
  });
});
