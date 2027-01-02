// "Show me" on a step, the page where the times are set, and "Any left?" after
// a dish is logged. The player is stood in for by a plain <video>; the actions
// by mocks (`videoTimes.test.ts` runs the real one).

import { useEffect, useRef, type ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  saveStepTimes: vi.fn(),
  logCooked: vi.fn(),
  putAwayLeftover: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/recipe/bread",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: mocks.push, refresh: vi.fn() }),
}));
vi.mock("recipe-editor/controller/actions/videoTimes", () => ({
  saveStepTimes: mocks.saveStepTimes,
}));
vi.mock("recipe-editor/controller/actions/cooked", () => ({
  logCooked: mocks.logCooked,
  changeCooked: vi.fn(),
  forgetCooked: vi.fn(),
}));
vi.mock("recipe-editor/controller/actions/cookedOnce", () => ({
  logCookedOnce: vi.fn(),
}));
vi.mock("recipe-editor/controller/actions/leftovers", () => ({
  putAwayLeftover: mocks.putAwayLeftover,
}));
vi.mock("../websites/recipe-website/editor/src/cooked/NextTime", () => ({
  NextTime: () => null,
}));
vi.mock(
  "@discontent/component-library/components/VideoPlayer",
  async (original) => {
    const { useVideoPlayer } =
      await import("@discontent/component-library/components/VideoPlayer/Provider");
    return {
      ...(await original<object>()),
      VideoPlayer: ({
        src,
        title,
        onTimeUpdate,
        onError,
      }: ComponentProps<"video">) => {
        const ref = useRef<HTMLVideoElement>(null);
        const [, dispatch] = useVideoPlayer();
        useEffect(() => {
          dispatch({ type: "SET_VIDEO_ELEMENT", element: ref.current });
        }, [dispatch]);
        return (
          <video
            ref={ref}
            src={src as string}
            data-testid="player"
            data-title={title}
            onTimeUpdate={onTimeUpdate}
            onError={onError}
          />
        );
      },
    };
  },
);

import {
  RecipeVideoProvider,
  StepVideo,
} from "recipe-website-common/components/View/StepVideo";
import { playerStart } from "recipe-website-common/components/View/StepVideo/playerStart";
import { localDay } from "recipe-website-common/util/cookedEntry";
import { MadeItAfterCooking } from "../websites/recipe-website/editor/src/cooked/MadeIt";
import { VideoTimesEditor } from "../websites/recipe-website/editor/src/videoTimes/VideoTimesEditor";

const play = vi.fn();
const pause = vi.fn();
beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  play.mockReset().mockResolvedValue(undefined);
  pause.mockReset();
  HTMLMediaElement.prototype.play = play;
  HTMLMediaElement.prototype.pause = pause;
});
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const player = () => screen.getByTestId("player") as HTMLVideoElement;

describe("Show me", () => {
  const steps = (
    <>
      <StepVideo at={[0, 0]} number={1} />
      <StepVideo at={[1, 0]} number={2} />
    </>
  );

  it("is nowhere without times, or on a step without one", () => {
    const { rerender } = render(steps);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(
      <RecipeVideoProvider src="/bread.mp4" spots={[[undefined], [{ at: 90 }]]}>
        {steps}
      </RecipeVideoProvider>,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button")).toHaveAccessibleName(
      "Show me 1:30, step 2 in the video",
    );
    /* Said as it is seen, a real space in it: speech control goes by that. */
    expect(screen.getByRole("button").textContent).toBe("Show me 1:30");
  });

  it("stops where the next step starts, once, and plays it again", () => {
    render(
      <RecipeVideoProvider src="/bread.mp4" spots={[[{ at: 10, until: 60 }]]}>
        {steps}
      </RecipeVideoProvider>,
    );
    press(/^Show me .*step 1 /);
    const at = (seconds: number) => {
      player().currentTime = seconds;
      fireEvent.timeUpdate(player());
    };
    at(59);
    expect(pause).not.toHaveBeenCalled();
    at(60.2);
    expect(pause).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("That’s this step");
    /* Watched on from there: not stopped again. */
    at(61);
    expect(pause).toHaveBeenCalledOnce();
    press("Again");
    expect(player().currentTime).toBe(10);
    expect(play).toHaveBeenCalledOnce();
    at(60.1);
    expect(pause).toHaveBeenCalledTimes(2);

    press("Close video");
    expect(screen.queryByTestId("player")).toBeNull();
    expect(screen.getByRole("button", { name: /^Show me/ })).toHaveFocus();
  });

  it("says so when the video doesn't load", () => {
    render(
      <RecipeVideoProvider src="/bread.mp4" spots={[[{ at: 10 }]]}>
        {steps}
      </RecipeVideoProvider>,
    );
    press(/^Show me .*step 1 /);
    fireEvent.error(player());
    expect(screen.getByText(/The video didn’t load/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Again" })).toBeNull();
  });

  it("starts each player the way it takes", () => {
    expect(playerStart("https://youtu.be/BREAD123456", 30)).toEqual({
      config: { youtube: { start: 30 } },
    });
    expect(playerStart("https://vimeo.com/123", 30)).toEqual({ start: 30 });
    expect(playerStart("https://vimeo.com/123", undefined)).toEqual({});
  });
});

describe("setting the times", () => {
  const VIDEO = "https://youtu.be/BREAD123456";
  const show = (at: (number | null)[] = [null, null, null]) =>
    render(
      <VideoTimesEditor
        slug="bread"
        video={VIDEO}
        src={VIDEO}
        canFind
        steps={["Mix.", "Fold.", "Bake."].map((text, i) => ({
          of: `mark-${i}`,
          text,
          at: at[i],
        }))}
      />,
    );
  const field = (step: number) =>
    screen.getByLabelText(`Where step ${step} starts`) as HTMLInputElement;

  it("takes the video's own time, or a typed one, and saves every step", async () => {
    mocks.saveStepTimes.mockResolvedValue({ timed: 2 });
    show([5, null, null]);
    expect(field(1).value).toBe("0:05");
    player().currentTime = 72.9;
    press("Step 2 starts here");
    expect(field(2).value).toBe("1:12");
    press("Play step 1");
    expect(player().currentTime).toBe(5);
    press("Clear step 1's time");
    fireEvent.change(field(3), { target: { value: "2:99" } });
    press("Save");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Step 3 needs a time like 4:12.",
    );
    expect(field(3)).toHaveFocus();
    expect(mocks.saveStepTimes).not.toHaveBeenCalled();
    fireEvent.change(field(3), { target: { value: "2:09" } });
    press("Save");
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/recipe/bread"),
    );
    expect(mocks.saveStepTimes).toHaveBeenCalledExactlyOnceWith("bread", {
      video: VIDEO,
      steps: [
        { of: "mark-0", at: null },
        { of: "mark-1", at: 72 },
        { of: "mark-2", at: 129 },
      ],
    });
  });

  it("stays, and says why, when a save is refused", async () => {
    mocks.saveStepTimes.mockResolvedValue({ error: "It changed." });
    show([5, null, null]);
    press("Save");
    expect(await screen.findByRole("alert")).toHaveTextContent("It changed.");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("fills only the empty ones with guesses, marked until they are changed", async () => {
    const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        steps: [
          { at: 99, from: "chapter", words: ["mix"] },
          { at: 40, from: "captions", words: ["fold", "letter"] },
          { words: [] },
        ],
      }),
    );
    show([5, null, null]);
    press("Find the steps for me");
    const guess = await screen.findByTestId("video-time-guess");
    expect(guess).toHaveTextContent(
      "Guess, from what is said there (fold, letter)",
    );
    expect(screen.getByText(/^Found 1 of 2\./)).toBeVisible();
    expect([field(1).value, field(2).value, field(3).value]).toEqual([
      "0:05",
      "0:40",
      "",
    ]);
    fireEvent.change(field(2), { target: { value: "0:41" } });
    expect(screen.queryByTestId("video-time-guess")).toBeNull();
    fetched.mockResolvedValue(
      Response.json(
        { error: { message: "YouTube said no." } },
        { status: 502 },
      ),
    );
    press("Find the steps for me");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "YouTube said no.",
    );
    fetched.mockRestore();
  });
});

describe("Any left?", () => {
  const log = async (day?: string) => {
    press("Made it");
    if (day) {
      fireEvent.change(screen.getByLabelText("Day you made it"), {
        target: { value: day },
      });
    }
    await act(async () => press("Save"));
  };
  beforeEach(() => {
    mocks.logCooked.mockResolvedValue({ ok: true });
    mocks.putAwayLeftover.mockResolvedValue({ ok: true });
  });

  it("is asked once a dish is logged, and puts some away for that day", async () => {
    render(<MadeItAfterCooking recipe="dal" name="Dal" leftovers />);
    expect(screen.queryByTestId("any-left")).toBeNull();
    await log();
    press("Put some away");
    fireEvent.change(screen.getByLabelText("Portions"), {
      target: { value: "3" },
    });
    await act(async () => press("Save"));
    expect(mocks.putAwayLeftover).toHaveBeenCalledExactlyOnceWith({
      recipe: "dal",
      portions: 3,
      place: "fridge",
      made: localDay(),
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "the leftovers are put away",
    );
    expect(screen.queryByTestId("any-left")).toBeNull();
  });

  it("takes No for an answer", async () => {
    render(<MadeItAfterCooking recipe="dal" name="Dal" leftovers />);
    await log();
    fireEvent.click(
      within(screen.getByTestId("any-left")).getByRole("button", {
        name: "No",
      }),
    );
    expect(screen.queryByTestId("any-left")).toBeNull();
    expect(screen.getByRole("button", { name: "Made it" })).toHaveFocus();
    expect(mocks.putAwayLeftover).not.toHaveBeenCalled();
  });

  it("isn't asked of a drink, or of a dish from long ago", async () => {
    const { unmount } = render(
      <MadeItAfterCooking recipe="negroni" name="Negroni" />,
    );
    await log();
    expect(mocks.logCooked).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("any-left")).toBeNull();
    unmount();
    render(<MadeItAfterCooking recipe="dal" name="Dal" leftovers />);
    await log("2026-01-05");
    expect(mocks.logCooked).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("any-left")).toBeNull();
  });
});
