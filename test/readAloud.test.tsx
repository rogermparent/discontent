import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChoicesProvider } from "recipe-website-common/components/View/Choices";
import { FocusViewButton } from "recipe-website-common/components/View/FocusView";
import { MultiplierProvider } from "recipe-website-common/components/View/Multiplier/Provider";
import {
  KitchenTimers,
  TimersProvider,
} from "recipe-website-common/components/View/Timers";
import { UnitProvider } from "recipe-website-common/components/View/Units";
import type { Recipe } from "recipe-website-common/controller/types";
import { readVariations } from "recipe-website-common/util/readChoices";

/*
 * The cook view read aloud (`docs/cook-aloud.md`): the button, what is said when,
 * and the big taps. The voice is a stand-in that keeps what it was given.
 */

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => "/recipe/tart",
}));

const RECIPE = {
  name: "Tart",
  date: 0,
  ingredients: [{ ingredient: '<Multiplyable baseNumber="2" /> cups flour' }],
  instructions: [
    { text: "Sift the flour." },
    { text: "Bake for 40 minutes, then rest 10 minutes." },
    { text: "Serve." },
  ],
} as unknown as Recipe;

let voices: {
  lang: string;
  localService: boolean;
  default: boolean;
  voiceURI: string;
}[];
let spoken: string[];
const cancel = vi.fn();

function open() {
  window.history.replaceState(null, "", "/recipe/tart?cook=1");
  render(
    <KitchenTimers>
      <MultiplierProvider slug="tart">
        <UnitProvider lines={[]} drink={false}>
          <TimersProvider recipe="Tart" page="/recipe/tart">
            <ChoicesProvider slug="tart" choices={readVariations(RECIPE)}>
              <FocusViewButton
                name="Tart"
                slug="tart"
                ingredients={RECIPE.ingredients}
                instructions={RECIPE.instructions}
                uses={[[[0]], [[]], [[]]]}
              />
            </ChoicesProvider>
          </TimersProvider>
        </UnitProvider>
      </MultiplierProvider>
    </KitchenTimers>,
  );
}
const toggle = () => screen.queryByRole("button", { name: "Read aloud" });
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 12) });
  spoken = [];
  voices = [
    { lang: "en-US", localService: true, default: true, voiceURI: "own" },
  ];
  cancel.mockReset();
  vi.stubGlobal("speechSynthesis", {
    getVoices: () => voices,
    speak: ({ text }: { text: string }) => spoken.push(text),
    cancel,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      constructor(readonly text: string) {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("read aloud", () => {
  it("is offered only by a device with a voice of its own", () => {
    voices = [
      { lang: "en-US", localService: false, default: true, voiceURI: "online" },
    ];
    open();
    expect(toggle()).toBeNull();
  });

  it("says nothing until it is asked, then each step as it comes up", () => {
    open();
    expect(spoken).toEqual([]);
    press("Read aloud");
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
    expect(spoken).toEqual([
      "Step 1 of 3.",
      "Sift the flour.",
      "For this step:",
      "2 cups flour.",
    ]);
    spoken = [];
    press("Done, next");
    expect(spoken[0]).toBe("Step 2 of 3.");
    spoken = [];
    press("Say again");
    expect(spoken[0]).toBe("Step 2 of 3.");
    spoken = [];
    press("Back");
    expect(spoken[0]).toBe("Step 1 of 3.");
    spoken = [];
    press("Read aloud");
    expect(cancel).toHaveBeenCalled();
    expect(spoken).toEqual([]);
    expect(screen.queryByTestId("big-taps")).toBeNull();
  });

  it("has the step's timers as big buttons, the same timers as in its words", () => {
    open();
    press("Read aloud");
    press("Done, next");
    press("Start the 40 minutes timer");
    expect(
      screen.getByRole("button", { name: /^Pause timer: 40 minutes/ }),
    ).toBeVisible();
    press(/^Pause the 40 minutes timer · 40:00 left/);
    expect(
      screen.getByRole("button", { name: /^Resume timer: 40 minutes/ }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Start the 10 minutes timer" }),
    ).toBeVisible();
  });

  it("is quiet for an alarm, and doesn't talk over it", () => {
    open();
    press("Read aloud");
    press("Done, next");
    press("Start the 10 minutes timer");
    cancel.mockClear();
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 25, 12, 11) });
    fireEvent(document, new Event("visibilitychange"));
    expect(
      screen.getAllByRole("button", { name: /^Stop Step 2/ })[0],
    ).toBeVisible();
    expect(cancel).toHaveBeenCalled();
    spoken = [];
    press("Done, next");
    expect(spoken).toEqual([]);
    /* Asked for, it is said. */
    press("Say again");
    expect(spoken).toEqual(["Last step.", "Serve."]);
  });

  it("is on again in the next dish today", () => {
    open();
    press("Read aloud");
    cleanup();
    spoken = [];
    open();
    expect(spoken[0]).toBe("Step 1 of 3.");
  });
});
