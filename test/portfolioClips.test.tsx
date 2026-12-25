import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectView } from "@discontent/projects-collection/components/View";
import { readClips } from "@discontent/projects-collection/controller/data/readClips";

/*
 * Clips in a case study: a picture line whose file is a video. The page is
 * often written before the clip is made, so what a missing one leaves matters
 * as much as how one plays.
 */
const CLIP = "/uploads/project/editor/uploads/import.mp4";
const STILL = "/uploads/project/editor/uploads/import.jpg";
const content = `Before.\n\n![Importing a recipe](${CLIP})\n\nAfter.`;
const show = (clips: string[], text = content) =>
  render(
    <ProjectView
      slug="editor"
      project={{ name: "Editor", date: 0, content: text }}
      clips={clips}
    />,
  );

let see: (visible: boolean) => void;
let calm = false;
const play = vi.fn(async function (this: HTMLVideoElement) {
  Object.defineProperty(this, "paused", { value: false, configurable: true });
});
const pause = vi.fn(function (this: HTMLVideoElement) {
  Object.defineProperty(this, "paused", { value: true, configurable: true });
  this.dispatchEvent(new Event("pause"));
});

beforeEach(() => {
  calm = false;
  play.mockClear();
  pause.mockClear();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(tell: (entries: { isIntersecting: boolean }[]) => void) {
        see = (isIntersecting) => act(() => tell([{ isIntersecting }]));
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: calm && query.includes("reduce"),
  }));
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pause);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a clip that is there", () => {
  it("is a silent player with its still, and its words under it", () => {
    const { container } = show([CLIP, STILL]);
    const video = container.querySelector("video")!;
    expect(video.getAttribute("src")).toBe(CLIP);
    expect(video.getAttribute("poster")).toBe(STILL);
    expect(video.muted).toBe(true);
    expect(video.controls).toBe(true);
    expect(video.autoplay).toBe(false);
    expect(screen.getByText("Importing a recipe")).toBeTruthy();
  });

  it("starts in view, rests out of view, and goes on when it is back", () => {
    show([CLIP, STILL]);
    see(true);
    expect(play).toHaveBeenCalledTimes(1);
    see(false);
    expect(pause).toHaveBeenCalledTimes(1);
    see(true);
    expect(play).toHaveBeenCalledTimes(2);
  });

  it("stays paused once the reader has paused it", () => {
    const { container } = show([CLIP, STILL]);
    see(true);
    act(() => container.querySelector("video")!.pause());
    see(false);
    see(true);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("never starts itself for a reader who asked for less motion", () => {
    calm = true;
    show([CLIP, STILL]);
    see(true);
    expect(play).not.toHaveBeenCalled();
  });

  it("falls back to its still when the file won't play", () => {
    const { container } = show([CLIP, STILL]);
    fireEvent.error(container.querySelector("video")!);
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector("img")!.getAttribute("src")).toBe(STILL);
  });
});

describe("a clip that isn't made yet", () => {
  it("leaves its still, with the same words", () => {
    const { container } = show([STILL]);
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector("img")!.getAttribute("src")).toBe(STILL);
    expect(screen.getByText("Importing a recipe")).toBeTruthy();
  });

  it("leaves nothing at all without a still", () => {
    const { container } = show([]);
    expect(container.querySelector("video, img")).toBeNull();
    expect(screen.queryByText("Importing a recipe")).toBeNull();
    expect(screen.getByText("After.")).toBeTruthy();
  });
});

it("leaves an ordinary picture alone", () => {
  const { container } = show(
    [],
    "![A page](/uploads/project/editor/uploads/a.png)",
  );
  expect(container.querySelector("img")!.getAttribute("alt")).toBe("A page");
});

describe("readClips", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "clips-"));
    vi.stubEnv("CONTENT_DIRECTORY", dir);
    const uploads = join(dir, "uploads/project/editor/uploads");
    await mkdir(uploads, { recursive: true });
    await writeFile(join(uploads, "import.jpg"), "");
    await writeFile(join(uploads, "build.mp4"), "");
    await writeFile(join(dir, "secret.mp4"), "");
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  it("names the files that are there, clips and stills apart", async () => {
    const build = CLIP.replace("import", "build");
    expect(await readClips(`${content}\n\n![Build](${build})`)).toEqual([
      STILL,
      build,
    ]);
  });

  it("answers for a study with no clips, no text, or a path out of the site", async () => {
    expect(await readClips("Prose.")).toEqual([]);
    expect(await readClips()).toEqual([]);
    expect(await readClips("![x](/uploads/../../../../etc/x.mp4)")).toEqual([]);
  });
});
