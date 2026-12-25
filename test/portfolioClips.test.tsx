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
import sharp from "sharp";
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
const DARK_CLIP = CLIP.replace(".mp4", "-dark.mp4");
const DARK_STILL = CLIP.replace(".mp4", "-dark.jpg");
const files = (...names: string[]) =>
  Object.fromEntries(names.map((name) => [name, {}]));
const show = (clips: string[], text = content) =>
  render(
    <ProjectView
      slug="editor"
      project={{ name: "Editor", date: 0, content: text }}
      clips={files(...clips)}
    />,
  );

let see: (visible: boolean) => Promise<void>;
let calm = false;
const ask = vi.fn(async () => new Response("clip", { status: 200 }));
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
  ask.mockClear();
  vi.stubGlobal("fetch", ask);
  URL.createObjectURL = () => "blob:clip";
  URL.revokeObjectURL = () => undefined;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(tell: (entries: { isIntersecting: boolean }[]) => void) {
        see = (isIntersecting) => act(async () => tell([{ isIntersecting }]));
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

  it("starts in view, rests out of view, and goes on when it is back", async () => {
    show([CLIP, STILL]);
    await see(true);
    expect(play).toHaveBeenCalledTimes(1);
    await see(false);
    expect(pause).toHaveBeenCalledTimes(1);
    await see(true);
    expect(play).toHaveBeenCalledTimes(2);
  });

  /* Safari asks for parts, and Cloudflare Pages answers with the whole. */
  it("plays a copy fetched whole, once, and not before it is wanted", async () => {
    const { container } = show([CLIP, STILL]);
    const video = container.querySelector("video")!;
    expect(video.getAttribute("preload")).toBe("none");
    expect(ask).not.toHaveBeenCalled();
    await see(true);
    await see(false);
    await see(true);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith(CLIP);
    expect(video.getAttribute("src")).toBe("blob:clip");
  });

  it("plays from its address when it can't be fetched", async () => {
    ask.mockRejectedValueOnce(new Error("offline"));
    const { container } = show([CLIP, STILL]);
    await see(true);
    expect(container.querySelector("video")!.getAttribute("src")).toBe(CLIP);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("stays paused once the reader has paused it", async () => {
    const { container } = show([CLIP, STILL]);
    await see(true);
    act(() => container.querySelector("video")!.pause());
    await see(false);
    await see(true);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("starts only when asked for a reader who wants less motion", async () => {
    calm = true;
    const { container } = show([CLIP, STILL]);
    await see(true);
    expect(play).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
    /* Their own press, as the browser reports it. */
    await act(async () => {
      fireEvent.play(container.querySelector("video")!);
    });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("tries the fetched copy when its address won't play, then the still", async () => {
    const { container } = show([CLIP, STILL]);
    const fail = () =>
      act(async () => {
        fireEvent.error(container.querySelector("video")!);
      });
    await fail();
    expect(container.querySelector("video")!.getAttribute("src")).toBe(
      "blob:clip",
    );
    await fail();
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector("img")!.getAttribute("src")).toBe(STILL);
  });

  it("shows each theme its own, and says its words once", () => {
    const { container } = show([CLIP, STILL, DARK_CLIP, DARK_STILL]);
    const [light, dark] = container.querySelectorAll("video");
    expect(light.className).toContain("dark:hidden");
    expect(dark.className).toContain("hidden dark:block");
    expect(dark.getAttribute("src")).toBe(DARK_CLIP);
    expect(dark.getAttribute("poster")).toBe(DARK_STILL);
    expect(screen.getAllByText("Importing a recipe")).toHaveLength(1);
  });

  it("keeps the place its still has the shape of", () => {
    const { container } = render(
      <ProjectView
        slug="editor"
        project={{ name: "Editor", date: 0, content }}
        clips={{ [CLIP]: {}, [STILL]: { width: 1200, height: 900 } }}
      />,
    );
    expect(container.querySelector("video")!.style.aspectRatio).toBe(
      "1200 / 900",
    );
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
    await sharp({
      create: { width: 40, height: 30, channels: 3, background: "teal" },
    })
      .jpeg()
      .toFile(join(uploads, "import.jpg"));
    await writeFile(join(uploads, "build.mp4"), "");
    await writeFile(join(dir, "secret.mp4"), "");
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  it("names the files that are there, clips and stills apart", async () => {
    const build = CLIP.replace("import", "build");
    expect(await readClips(`${content}\n\n![Build](${build})`)).toEqual({
      [STILL]: { width: 40, height: 30 },
      [build]: {},
    });
  });

  it("answers for a study with no clips, no text, or a path out of the site", async () => {
    expect(await readClips("Prose.")).toEqual({});
    expect(await readClips()).toEqual({});
    expect(await readClips("![x](/uploads/../../../../etc/x.mp4)")).toEqual({});
  });
});
