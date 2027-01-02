// @vitest-environment node
//
// A recipe's stored video times: found again after its steps move or change,
// dropped with another video, and saved in a real git repository.

import { mkdtemp, readJson, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { simpleGit, type SimpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import type {
  InstructionEntry,
  Recipe,
} from "recipe-website-common/controller/types";
import { readVideoClock } from "recipe-website-common/util/videoClock";
import { stepVideoTimes } from "recipe-website-common/util/stepVideoTimes";
import {
  setVideoTimes,
  stepMark,
  videoKey,
  videoSpots,
  videoTimesOf,
  withVideoTimes,
} from "recipe-website-common/util/videoTimes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import { writeLineChange } from "../websites/recipe-website/editor/controller/curation/changeLine";
import { saveVideoTimes } from "../websites/recipe-website/editor/controller/curation/saveVideoTimes";
import {
  createRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";

const VIDEO = "https://www.youtube.com/watch?v=BREAD123456";
const STEPS: InstructionEntry[] = [
  { text: "Mix the dough." },
  {
    name: "Shape",
    instructions: [
      { text: "Fold it like a letter." },
      { text: "Let it rest." },
    ],
  },
  { text: "Bake." },
];
const BREAD: Recipe = {
  name: "Bread",
  date: 1,
  video: VIDEO,
  instructions: STEPS,
};
const timed = (times: (number | null)[][], recipe = BREAD): Recipe => ({
  ...recipe,
  videoTimes: videoTimesOf(recipe, times),
});
const SET = timed([[10], [60, null], [200]]);

describe("a recipe's video times", () => {
  it("are read back by entry and step", () => {
    expect(SET.videoTimes).toMatchObject({
      video: "youtube.com/watch/BREAD123456",
      count: 4,
      steps: [
        { step: 1, at: 10 },
        { step: 2, at: 60 },
        { step: 4, at: 200 },
      ],
    });
    expect(setVideoTimes(SET)).toEqual([[10], [60, undefined], [200]]);
    expect(videoTimesOf(BREAD, [[null], [null, null], [null]])).toBe(undefined);
  });

  it("follow a step that moved, and one that was reworded in its place", () => {
    const moved = { ...SET, instructions: [STEPS[2], STEPS[0], STEPS[1]] };
    expect(setVideoTimes(moved)).toEqual([[200], [10], [60, undefined]]);
    const reworded = {
      ...SET,
      instructions: [{ text: "Mix the dough well." }, ...STEPS.slice(1)],
    };
    expect(setVideoTimes(reworded)).toEqual([[10], [60, undefined], [200]]);
    /* Scaling a number in it is no new wording. */
    expect(stepMark('Add <Multiplyable baseNumber="2" /> eggs')).toBe(
      stepMark("add 2 eggs"),
    );
  });

  it("are not guessed for a new step", () => {
    const added = {
      ...SET,
      instructions: [{ text: "Heat the oven." }, ...STEPS.slice(1)],
    };
    added.instructions.push({ text: "Cool." });
    expect(setVideoTimes(added)).toEqual([
      [undefined],
      [60, undefined],
      [200],
      [undefined],
    ]);
  });

  it("are another video's no longer, and the same one's however it is written", () => {
    expect(
      setVideoTimes({ ...SET, video: "https://youtu.be/BREAD123456?t=30" }),
    ).toBeDefined();
    const other = { ...SET, video: "https://youtu.be/OTHER123456" };
    expect(setVideoTimes(other)).toBe(undefined);
    expect("videoTimes" in withVideoTimes(other)).toBe(false);
    expect(videoKey("https://vimeo.com/123#t=5s")).toBe(
      videoKey("https://vimeo.com/123"),
    );
  });

  it("play to the next step's, and use one written in the words", () => {
    expect(videoSpots(SET)).toEqual([
      [{ at: 10, until: 60 }],
      [{ at: 60, until: 200 }, undefined],
      [{ at: 200 }],
    ]);
    expect(videoSpots(BREAD)).toBe(undefined);
    const written = {
      ...BREAD,
      instructions: [
        { text: "<VideoTime time={90}>Fold</VideoTime> it." },
        { text: "Bake." },
      ],
    };
    expect(videoSpots(written)).toEqual([[{ at: 90 }], [undefined]]);
    /* Two starting together: both play on past it. */
    expect(videoSpots(timed([[10], [10, 12], [200]]))![0]).toEqual([
      { at: 10, until: 200 },
    ]);
  });

  it("stand when the rest are guessed", () => {
    const guessed = stepVideoTimes(
      STEPS,
      { chapters: [{ title: "Bake", start: 300 }], cues: [] },
      setVideoTimes(SET),
    );
    expect(guessed.map(({ at, from }) => [at, from])).toEqual([
      [10, "written"],
      [60, "written"],
      [undefined, undefined],
      [200, "written"],
    ]);
  });

  it("are typed as a video shows them", () => {
    expect(
      ["4:12", " 1:02:09 ", "95", "0:05", "4:72", "a", "1:2:3:4", ""].map(
        readVideoClock,
      ),
    ).toEqual([252, 3729, 95, 5, undefined, undefined, undefined, undefined]);
  });
});

describe("saving them", () => {
  let directory: string;
  let git: SimpleGit;
  let ctx: CurationContext;
  const stored = (): Promise<Recipe> =>
    readJson(join(directory, "recipes", "data", "bread", "recipe.json"));
  const sent = (times: (number | null)[], steps = STEPS, video = VIDEO) => ({
    video,
    steps: steps
      .flatMap((entry) =>
        "instructions" in entry ? entry.instructions : [entry],
      )
      .map(({ text }, i) => ({ of: stepMark(text), at: times[i] })),
  });

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "video-times-"));
    await writeFile(
      join(directory, ".gitignore"),
      derivedContentPaths(recipeContentTypes),
    );
    git = simpleGit(directory);
    await git.init();
    await git.addConfig("user.name", "Test");
    await git.addConfig("user.email", "test@example.com");
    await git.add(".").commit("start");
    ctx = {
      contentDirectory: directory,
      author: { name: "Ann", email: "ann@test.local" },
    };
    await createRecipe(ctx, {
      name: "Bread",
      slug: "bread",
      videoUrl: VIDEO,
      instructions: STEPS,
    });
  });
  afterEach(async () => {
    await closeCachedEnvironments();
    await rm(directory, { recursive: true, force: true });
  });

  it("is one commit, none when nothing changed, and clears them", async () => {
    const commits = async () => (await git.log()).total;
    const before = await commits();
    expect(await saveVideoTimes(ctx, "bread", sent([5, 60, null, 90]))).toEqual(
      { timed: 3 },
    );
    expect(setVideoTimes(await stored())).toEqual([[5], [60, undefined], [90]]);
    expect(await commits()).toBe(before + 1);
    expect((await git.log()).latest?.message).toBe("Set video times: bread");
    await saveVideoTimes(ctx, "bread", sent([5, 60, null, 90]));
    expect(await commits()).toBe(before + 1);
    await saveVideoTimes(ctx, "bread", sent([null, null, null, null]));
    expect("videoTimes" in (await stored())).toBe(false);
  });

  it("is refused once the steps or the video are others", async () => {
    await updateRecipe(ctx, "bread", {
      instructions: [...STEPS, { text: "Cool." }],
    });
    expect(await saveVideoTimes(ctx, "bread", sent([5, 60, null, 90]))).toBe(
      "changed",
    );
    await updateRecipe(ctx, "bread", {
      instructions: STEPS,
      videoUrl: "https://youtu.be/OTHER123456",
    });
    expect(await saveVideoTimes(ctx, "bread", sent([5, 60, null, 90]))).toBe(
      "changed",
    );
    expect("videoTimes" in (await stored())).toBe(false);
  });

  it("keeps them through an edit, a line change and a new name, not a new video", async () => {
    await saveVideoTimes(ctx, "bread", sent([5, 60, null, 90]));
    await updateRecipe(ctx, "bread", { description: "Good." });
    await writeLineChange(ctx, "bread", {
      place: { part: "step", entry: 0, step: 0 },
      was: "Mix the dough.",
      text: "Mix the dough until smooth.",
    });
    expect(setVideoTimes(await stored())).toEqual([[5], [60, undefined], [90]]);
    /* Marked by its words as they are now: it can move next. */
    await updateRecipe(ctx, "bread", {
      instructions: [STEPS[2], { text: "Mix the dough until smooth." }],
    });
    expect(setVideoTimes(await stored())).toEqual([[90], [5]]);
    await updateRecipe(ctx, "bread", {
      videoUrl: "https://youtu.be/OTHER123456",
    });
    expect("videoTimes" in (await stored())).toBe(false);
  });
});
