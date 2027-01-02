// @vitest-environment node
//
// Where a recipe's steps are in its video: captions read, steps laid along
// them in order, and the one yt-dlp run that fetches them (a stand-in script
// here, so no real yt-dlp and no network).

import { chmod, mkdtemp, readFile, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readJson3, readVtt } from "recipe-website-common/util/captions";
import {
  stepVideoTimes,
  wordStem,
} from "recipe-website-common/util/stepVideoTimes";
import { videoClock } from "recipe-website-common/util/videoClock";
import type { InstructionEntry } from "recipe-website-common/controller/types";
import { proposeVideoTimes } from "../websites/recipe-website/editor/controller/curation/videoTimes";
import {
  captionArgs,
  readVideoWords,
} from "../websites/recipe-website/editor/controller/videoCaptions";
import { formatVideoTimes } from "../websites/recipe-website/editor/cli/commands/videoTimes";

/* A bread video as they go: a chatty start that lists everything, the work,
 * asides, and a goodbye. */
const BREAD: [number, string][] = [
  [0, "hey everybody welcome back to the channel"],
  [4, "today we're making focaccia with rosemary and flaky salt"],
  [9, "it's the easiest bread you'll ever bake no kneading at all"],
  [15, "all you need is flour water yeast olive oil and salt"],
  [22, "before we start hit that subscribe button"],
  [31, "alright so in a big bowl I've got my flour"],
  [36, "yeast and salt give that a whisk"],
  [42, "now pour in the warm water and stir it"],
  [48, "with a wooden spoon until there's no dry flour left"],
  [55, "it's going to look shaggy and that's fine"],
  [70, "cover the bowl with plastic wrap"],
  [75, "and that goes in the fridge overnight"],
  [80, "you can leave it up to three days it only gets better"],
  [98, "okay it's the next day look at those bubbles"],
  [105, "grab a sheet pan and be generous with the olive oil"],
  [112, "tip the dough out onto the pan and stretch it to the corners"],
  [120, "if it springs back let it relax ten minutes"],
  [140, "let that rise somewhere warm till it's puffy a couple of hours"],
  [165, "now the fun part oil your fingers"],
  [170, "and press dimples all the way down"],
  [176, "scatter over the rosemary and plenty of flaky salt"],
  [190, "into a hot oven four fifty for about twenty five minutes"],
  [197, "until it's deep golden brown on top"],
  [215, "let it cool on a rack before you slice it I know it's hard"],
  [230, "oh my gosh listen to that crunch"],
  [240, "thanks for watching see you next week"],
];
const cues = BREAD.map(([start, text]) => ({ start, text }));
const STEPS: InstructionEntry[] = [
  { text: "Whisk the flour, yeast and salt in a large bowl." },
  {
    text: "Pour in the warm water and stir with a wooden spoon until no dry flour remains.",
  },
  { text: "Cover with plastic wrap and refrigerate overnight." },
  {
    name: "Bake",
    instructions: [
      {
        text: "Coat a sheet pan with the olive oil. Turn out the dough and stretch it toward the corners.",
      },
      { text: "Let rise in a warm place until puffy, about 2 hours." },
      {
        text: "Oil your fingers and press dimples into the dough. Scatter with rosemary and flaky salt.",
      },
      {
        text: "Bake at 450°F for 25 minutes, until deep golden brown. Cool on a rack before slicing.",
      },
    ],
  },
];
const times = (steps: InstructionEntry[], video = {}) =>
  stepVideoTimes(steps, { chapters: [], cues, duration: 250, ...video });

describe("stepVideoTimes", () => {
  it("finds each step where it is done, not where it is listed", () => {
    const found = times(STEPS);
    const [flour, water, chill, pan, rise, dimple, bake] = found.map(
      ({ at }) => at!,
    );
    expect(flour).toBeGreaterThanOrEqual(31);
    expect(flour).toBeLessThanOrEqual(36);
    expect(water).toBeGreaterThanOrEqual(36);
    expect(water).toBeLessThanOrEqual(48);
    expect(chill).toBeGreaterThanOrEqual(55);
    expect(chill).toBeLessThanOrEqual(75);
    expect(pan).toBeGreaterThanOrEqual(98);
    expect(pan).toBeLessThanOrEqual(112);
    expect(rise).toBeGreaterThanOrEqual(112);
    expect(rise).toBeLessThanOrEqual(140);
    expect(dimple).toBeGreaterThanOrEqual(160);
    expect(dimple).toBeLessThanOrEqual(176);
    expect(bake).toBeGreaterThanOrEqual(176);
    expect(bake).toBeLessThanOrEqual(197);
    expect(found.map(({ number }) => number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(found[3]).toMatchObject({ entry: 3, step: 0, from: "captions" });
    expect(found[5].words).toContain("rosemary");
  });

  it("never goes backwards", () => {
    const found = times(STEPS).map(({ at }) => at!);
    expect(found).toEqual([...found].sort((a, b) => a - b));
  });

  it("gives no time to a step that isn't in the video", () => {
    const [glaze] = times([
      { text: "Simmer the balsamic vinegar with honey until syrupy." },
    ]);
    expect(glaze).toEqual({ entry: 0, step: 0, number: 1, words: [] });
  });

  it("goes by chapters alone where nothing is said", () => {
    const found = stepVideoTimes(
      [
        { text: "Mix the dough and knead for 10 minutes." },
        { text: "Shape the bagels." },
        { text: "Boil the bagels for 1 minute a side." },
        { text: "Serve." },
      ],
      {
        cues: [],
        duration: 600,
        chapters: [
          { title: "Intro", start: 0 },
          { title: "Mixing the dough", start: 40 },
          { title: "Shaping", start: 200 },
          { title: "Boiling", start: 330 },
          { title: "Outro", start: 560 },
        ],
      },
    );
    expect(found.map(({ at, from }) => [at, from])).toEqual([
      [40, "chapter"],
      [200, "chapter"],
      [330, "chapter"],
      [undefined, undefined],
    ]);
  });

  it("starts a step with the chapter that names it", () => {
    const chapters = [
      { title: "What you need", start: 0 },
      { title: "Bake", start: 186 },
    ];
    expect(times(STEPS, { chapters }).at(-1)).toMatchObject({
      at: 186,
      from: "chapter",
    });
  });

  it("keeps a time set by hand, and lays the rest around it", () => {
    const steps: InstructionEntry[] = [
      STEPS[0],
      { text: "<VideoTime time={100}>Pour in the water</VideoTime> and stir." },
      { text: "Scatter with rosemary and flaky salt." },
    ];
    const found = times(steps);
    expect(found[1]).toMatchObject({ at: 100, from: "written" });
    expect(found[0].at).toBeLessThan(100);
    expect(found[2].at).toBeGreaterThan(160);
  });

  it("starts at the recipe's own place in a video of several", () => {
    const found = times([{ text: "Mix the flour, yeast and salt." }], {
      from: 100,
    });
    expect(found[0].at ?? 100).toBeGreaterThanOrEqual(100);
  });

  it("answers for no steps and no video words", () => {
    expect(stepVideoTimes([], { chapters: [], cues: [] })).toEqual([]);
    expect(stepVideoTimes(STEPS, { chapters: [], cues: [] })).toHaveLength(7);
    expect(
      stepVideoTimes(STEPS, { chapters: [], cues: [] }).every(
        ({ at }) => at === undefined,
      ),
    ).toBe(true);
  });

  it.each([
    ["kneading", "knead"],
    ["chopped", "chop"],
    ["rolling", "roll"],
    ["baking", "bake"],
    ["tomatoes", "tomato"],
    ["berries", "berry"],
    ["dishes", "dish"],
    ["slices", "slice"],
  ])("reads %j as %j", (a, b) => {
    expect(wordStem(a)).toBe(wordStem(b));
  });

  it("writes a time as a video shows it", () => {
    expect([videoClock(0), videoClock(252.9), videoClock(3729)]).toEqual([
      "0:00",
      "4:12",
      "1:02:09",
    ]);
  });
});

describe("captions", () => {
  it("reads json3, sounds and blanks out", () => {
    expect(
      readJson3(
        JSON.stringify({
          events: [
            { tStartMs: 2500, segs: [{ utf8: "pour " }, { utf8: "it in" }] },
            { tStartMs: 0, segs: [{ utf8: "[Music]" }] },
            { tStartMs: 3000, segs: [{ utf8: "\n" }] },
            { tStartMs: 1000 },
            null,
          ],
        }),
      ),
    ).toEqual([{ start: 2.5, text: "pour it in" }]);
  });

  it.each(["", "<html>", "null", '{"events": 3}'])("reads %j as none", (raw) =>
    expect(readJson3(raw)).toEqual([]),
  );

  it("reads WebVTT, a rolling line once", () => {
    expect(
      readVtt(
        [
          "WEBVTT",
          "",
          "00:00:01.000 --> 00:00:03.000 align:start",
          "add the<00:00:01.500><c> flour</c>",
          "",
          "00:00:03.000 --> 00:00:05.000",
          "add the flour",
          "and the salt &amp; yeast",
          "",
          "1",
          "01:02.500 --> 01:04.000",
          "stir",
        ].join("\r\n"),
      ),
    ).toEqual([
      { start: 1, text: "add the flour" },
      { start: 3, text: "and the salt & yeast" },
      { start: 62.5, text: "stir" },
    ]);
  });
});

// --- the run ---------------------------------------------------------------------

const VIDEO = "https://www.youtube.com/watch?v=focaccia001";
let directory: string;
const before = { ...process.env };

/** A yt-dlp that writes `files` where `-o` says, prints `out`, and logs. */
async function standIn({
  files = {},
  out = { chapters: [{ title: "Bake", start_time: 186 }], duration: 250 },
  exit = 0,
}: {
  files?: Record<string, string>;
  out?: unknown;
  exit?: number;
}) {
  const script = join(directory, "yt-dlp.cjs");
  await writeFile(
    script,
    `#!/usr/bin/env node
const fs = require("fs");
const args = process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(join(directory, "args.json"))}, JSON.stringify(args));
const out = args[args.indexOf("-o") + 1];
for (const [ext, text] of Object.entries(${JSON.stringify(files)}))
  fs.writeFileSync(out.replace("%(ext)s", ext), text);
process.stdout.write(${JSON.stringify(JSON.stringify(out))});
process.exit(${exit});
`,
  );
  await chmod(script, 0o755);
  process.env.YTDLP_PATH = script;
}
const ran = async () =>
  JSON.parse(await readFile(join(directory, "args.json"), "utf8")) as string[];
const json3 = (lines: [number, string][]) =>
  JSON.stringify({
    events: lines.map(([start, text]) => ({
      tStartMs: start * 1000,
      segs: [{ utf8: text }],
    })),
  });

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "video-times-"));
});
afterEach(async () => {
  process.env = { ...before };
  await rm(directory, { recursive: true, force: true });
});

describe("readVideoWords", () => {
  it("reads chapters and captions in one run, and leaves no files", async () => {
    await standIn({ files: { "en.json3": json3(BREAD) } });
    const read = await readVideoWords(VIDEO);
    expect(read).toMatchObject({ status: "success", duration: 250 });
    if (read.status !== "success") return;
    expect(read.cues).toHaveLength(BREAD.length);
    const args = await ran();
    const out = args[args.indexOf("-o") + 1];
    await expect(readFile(out.replace("%(ext)s", "en.json3"))).rejects.toThrow(
      "ENOENT",
    );
  });

  it("never downloads the video, and never reads the address as an option", () => {
    const args = captionArgs(VIDEO, "/tmp/x");
    expect(args).toContain("--skip-download");
    expect(args).toContain("--no-playlist");
    expect(args.join(" ")).toContain("--use-extractors default,-generic");
    expect(args.slice(-2)).toEqual(["--", VIDEO]);
  });

  it("falls to the next track when the first is empty", async () => {
    await standIn({
      files: {
        "en.json3": json3([]),
        "en-orig.vtt":
          "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nadd the flour\n",
      },
    });
    expect(await readVideoWords(VIDEO)).toMatchObject({
      cues: [{ start: 1, text: "add the flour" }],
    });
  });

  it("still has the chapters where there are no captions", async () => {
    await standIn({});
    expect(await readVideoWords(VIDEO)).toMatchObject({
      status: "success",
      cues: [],
      chapters: [{ title: "Bake" }],
    });
  });

  it("asks nothing of an address the page can't play", async () => {
    await standIn({});
    expect(await readVideoWords("https://example.com/v.mp4")).toEqual({
      status: "not-a-video",
    });
    await expect(ran()).rejects.toThrow("ENOENT");
  });

  it("says when the video can't be opened, or yt-dlp isn't there", async () => {
    await standIn({ out: null });
    expect(await readVideoWords(VIDEO)).toMatchObject({ status: "error" });
    await standIn({ exit: 1 });
    expect(await readVideoWords(VIDEO)).toMatchObject({ status: "error" });
    process.env.YTDLP_PATH = join(directory, "nothing-here");
    expect(await readVideoWords(VIDEO)).toEqual({ status: "not-found" });
  });
});

describe("recipes video-times", () => {
  it("prints each guess with its reason and a link that starts there", async () => {
    await standIn({ files: { "en.json3": json3(BREAD) } });
    const proposal = await proposeVideoTimes({
      video: VIDEO,
      instructions: [...STEPS, { text: "Drizzle with hot honey." }],
    });
    const text = formatVideoTimes({ slug: "focaccia", ...proposal });
    expect(text).toContain("focaccia: 7 of 8 steps found");
    expect(text).toContain("read 1 chapter and 26 captions, 4:10 long");
    expect(text).toContain("  step 7: 3:06  chapter");
    expect(text).toContain("&t=186s");
    expect(text).toContain("  step 8: not found");
  });

  it("says why there is nothing to read", async () => {
    await expect(proposeVideoTimes({ instructions: STEPS })).rejects.toThrow(
      "no video",
    );
    await expect(
      proposeVideoTimes({ video: "clip.mp4", instructions: STEPS }),
    ).rejects.toThrow("Only a YouTube or Vimeo video");
  });
});
