// The note under the step that cooks the meat: the USDA's words, its chart
// linked, and nothing at all on a step that finishes none.

import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { DoneWhen } from "recipe-website-common/components/View/DoneWhen";
import { doneWhen } from "recipe-website-common/util/doneTemps";
import { DONE_SOURCE } from "recipe-website-common/util/doneWords";

describe("DoneWhen", () => {
  it("gives the number, whose it is, and the chart", () => {
    const [[done]] = doneWhen(
      [{ ingredient: "2 flank steaks" }],
      [{ text: "Grill the steaks until the center reads 130°F." }],
    );
    render(<DoneWhen done={done} />);
    expect(screen.getByTestId("done-when")).toHaveTextContent(
      "This recipe says 130°F for the flank steaks. USDA says 145°F inside, then 3 minutes’ rest. USDA temperature chart",
    );
    expect(screen.getByRole("link")).toHaveAttribute("href", DONE_SOURCE.href);
  });

  it.each([[undefined], [[]]])("is nothing for %j", (done) => {
    const { container } = render(<DoneWhen done={done} />);
    expect(container).toBeEmptyDOMElement();
  });
});
