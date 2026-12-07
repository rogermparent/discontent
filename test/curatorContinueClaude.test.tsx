import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

/*
 * 62i review (finding 3): `/curator`'s "Continue with Claude" button is
 * disabled while its pick-up starts; a click that fails gives focus back
 * to the button once React has committed the answer (55a's counter and
 * effect, never a focus straight after the `await`), described by the
 * alert that says why. A click that starts the run leaves focus to the
 * page that moves on to it. Also the line beside it and the note an
 * earlier pick-up's error leaves. No editor, no model: the harness plays
 * `CuratorApp.continueWithClaude`'s part.
 */

const { ContinueWithClaude, continueLine } =
  await import("../websites/recipe-website/editor/src/curator/ContinueWithClaude");

type CuratorModelOption =
  import("../websites/recipe-website/editor/controller/agent/curator").CuratorModelOption;

const CLAUDE: CuratorModelOption = {
  id: "claude",
  words: "Claude Sonnet 5 through the API",
  name: "Claude Sonnet 5",
  api: "anthropic",
  search: true,
  newerWebTools: false,
  maxCostUsd: 1,
};

/** `CuratorApp`'s part: starting, then the answer (an error said in an alert). */
function Harness({
  answer,
  note,
}: {
  answer: () => Promise<boolean>;
  note?: string;
}) {
  const [continuing, setContinuing] = useState(false);
  const [error, setError] = useState<string>();
  const onContinue = async () => {
    setContinuing(true);
    setError(undefined);
    const ok = await answer();
    setContinuing(false);
    if (!ok) setError("Run 01KSTOP was already continued with Claude.");
    return ok;
  };
  return (
    <>
      <ContinueWithClaude
        onContinue={onContinue}
        continuing={continuing}
        claude={CLAUDE}
        {...(note ? { note } : {})}
        {...(error ? { errorId: "continue-error" } : {})}
      />
      {error && (
        <p id="continue-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

describe("Continue with Claude (62i review)", () => {
  it("gives focus back to the button when the click fails, described by the alert", async () => {
    let settle: (ok: boolean) => void = () => {};
    render(
      <Harness
        answer={() =>
          new Promise<boolean>((resolve) => {
            settle = resolve;
          })
        }
      />,
    );
    const button = screen.getByRole("button", {
      name: "Continue with Claude",
    });
    fireEvent.click(button);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Starting…" })).toBeDisabled(),
    );
    expect(document.activeElement).not.toBe(button);

    settle(false);
    await waitFor(() => expect(document.activeElement).toBe(button));
    expect(button).toBeEnabled();
    expect(button).toHaveAccessibleName("Continue with Claude");
    expect(button).toHaveAttribute("aria-describedby", "continue-error");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Run 01KSTOP was already continued with Claude.",
    );

    /* A second failure focuses it again. */
    (document.activeElement as HTMLElement).blur();
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    settle(false);
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("leaves focus alone when the pick-up starts", async () => {
    render(<Harness answer={async () => true} />);
    const button = screen.getByRole("button", {
      name: "Continue with Claude",
    });
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeEnabled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.activeElement).not.toBe(button);
    expect(button).not.toHaveAttribute("aria-describedby");
  });

  it("says what it does, and what stopped an earlier pick-up", () => {
    render(
      <Harness
        answer={async () => true}
        note="The Claude run (01KPICK) stopped: overloaded — try again."
      />,
    );
    expect(screen.getByTestId("curator-continue-note")).toHaveTextContent(
      "The Claude run (01KPICK) stopped: overloaded — try again.",
    );
    expect(screen.getByTestId("curator-continue-claude")).toHaveTextContent(
      continueLine(CLAUDE),
    );
    expect(continueLine(CLAUDE)).toBe(
      "Asks the same again on Claude Sonnet 5, picking up this conversation · stops at $1.00 · its changes wait for you, as this run's would have",
    );
  });
});
