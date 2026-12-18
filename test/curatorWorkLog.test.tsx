import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

/*
 * 66c: a run's work log is one readout line — how it stands (the page's
 * one live line), its steps, how long, what it cost — and "Show steps"
 * opens the full log, which stays in the page while folded.
 */

const { WorkLog } =
  await import("../websites/recipe-website/editor/src/curator/WorkLog");

describe("the work log (66c)", () => {
  it("reads as one line and opens to the steps", () => {
    render(
      <WorkLog
        status="Finished"
        tone="done"
        facts={["7 steps", "1 min 12 s", "free"]}
      >
        <p>Searched the web twice</p>
      </WorkLog>,
    );
    expect(screen.getByRole("status").textContent).toBe("Finished");
    expect(screen.getByTestId("curator-readout-facts").textContent).toBe(
      "7 steps · 1 min 12 s · free",
    );
    const toggle = screen.getByRole("button", { name: "Show steps" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const steps = screen.getByTestId("curator-worklog-steps");
    expect(steps.hidden).toBe(true);
    /* Folded, the log is still the page's (counted, read by its text). */
    expect(steps.textContent).toContain("Searched the web twice");
    expect(toggle.getAttribute("aria-controls")).toBe(steps.id);

    fireEvent.click(toggle);
    expect(
      screen
        .getByRole("button", { name: "Hide steps" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
    expect(steps.hidden).toBe(false);
    expect(screen.getByTestId("curator-worklog").dataset.open).toBe("true");
  });

  it("carries Stop and a read error beside the readout, open or not", () => {
    render(
      <WorkLog
        status="Working: read the best pages…"
        tone="live"
        facts={["step 3 of 7"]}
        actions={<button type="button">Stop</button>}
        alerts={<p role="alert">Can&apos;t read this run right now</p>}
      >
        <p>steps</p>
      </WorkLog>,
    );
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(
      "Can't read this run right now",
    );
    expect(screen.getByTestId("curator-worklog-steps").hidden).toBe(true);
  });
});
