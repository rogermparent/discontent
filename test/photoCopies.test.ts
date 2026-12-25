// @vitest-environment node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  truncateSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { simpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pauseContentWrites } from "../packages/cms/fs/writeGate";
import { getStaticImageProps } from "../packages/next-static-image/src";
import {
  queueCopy,
  waitForCopies,
} from "../packages/next-static-image/src/copyQueue";
import { makePhotoCopiesBehind } from "../websites/recipe-website/common/controller/photoCopies";
import { queueChangedPhotos } from "../websites/recipe-website/editor/controller/instance/photos";
import { GET } from "../websites/recipe-website/editor/src/app/image/[...filePath]/route";

const UPLOAD = "uploads/recipe/pie/uploads/pie.jpg";
let content: string;
let before: string | undefined;
const readableChange = vi.fn();

beforeEach(() => {
  content = mkdtempSync(path.join(tmpdir(), "photo-copies-"));
  before = process.env.CONTENT_DIRECTORY;
  process.env.CONTENT_DIRECTORY = content;
  readableChange.mockReset();
  makePhotoCopiesBehind(readableChange);
});
afterEach(() => {
  waitForCopies();
  vi.restoreAllMocks();
  if (before === undefined) delete process.env.CONTENT_DIRECTORY;
  else process.env.CONTENT_DIRECTORY = before;
  rmSync(content, { recursive: true, force: true });
});

const at = (upload: string) => path.join(content, upload);
const copiesOf = (upload: string) => {
  const directory = path.join(content, "transformed-images", upload);
  return existsSync(directory)
    ? readdirSync(directory).filter((name) => !name.endsWith(".partial"))
    : [];
};
const copy = (width: number, upload = UPLOAD) =>
  `${upload}/${path.parse(upload).name}-w${width}q75.webp`;

async function photo(upload = UPLOAD, width = 1000, height = 750) {
  mkdirSync(path.dirname(at(upload)), { recursive: true });
  await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: "#884422",
      noise: { type: "gaussian", mean: 128, sigma: 30 },
    },
  })
    .jpeg()
    .toFile(at(upload));
}

/** What a page asks: the props of a full-width photo. */
const page = (upload = UPLOAD) =>
  getStaticImageProps(
    {
      srcPath: at(upload),
      localOutputDirectory: path.join(content, "transformed-images"),
    },
    { src: `/${upload}`, alt: "", width: 580, height: 450, sizes: "100vw" },
  );

const ask = (file: string) =>
  GET(
    new Request(`http://editor.example/image/${file}`) as Parameters<
      typeof GET
    >[0],
    { params: Promise.resolve({ filePath: file.split("/") }) },
  );

/** The width of the picture a browser would get. */
async function widthOf(response: Response) {
  expect(response.status).toBe(200);
  const bytes = Buffer.from(await response.arrayBuffer());
  return (await sharp(bytes).metadata()).width;
}

vi.setConfig({ testTimeout: 20_000 });

const PAGE_WIDTHS = [640, 750, 828, 1080, 1200, 1920, 2048, 3840];
const names = (widths: number[], stem = "pie") =>
  widths.map((width) => `${stem}-w${width}q75.webp`).sort();

describe("a page of a photo whose copies are not made", () => {
  it("does not wait, names the same files, and has them made", async () => {
    await photo();
    const { props } = await page();
    expect(copiesOf(UPLOAD)).toEqual([]);
    expect(props.srcSet).toContain(`/image/${copy(640)} 640w`);
    await vi.waitFor(
      () =>
        expect(copiesOf(UPLOAD)).toEqual(
          expect.arrayContaining(names(PAGE_WIDTHS)),
        ),
      { timeout: 15_000 },
    );

    waitForCopies();
    const first = statSync(at(`transformed-images/${copy(640)}`)).ino;
    const waited = await page();
    expect(waited.props).toEqual(props);
    expect(statSync(at(`transformed-images/${copy(640)}`)).ino).toBe(first);
  });

  it("gives a browser the copy it asks for, before the rest", async () => {
    await photo();
    await page();
    expect(await widthOf(await ask(copy(828)))).toBe(828);
    expect(copiesOf(UPLOAD).length).toBeLessThan(PAGE_WIDTHS.length);
  });

  it("shows the fallback for a file that is no picture", async () => {
    await photo();
    writeFileSync(at(UPLOAD), "not a picture");
    await expect(page()).rejects.toThrow(/unsupported image format/);
    expect(readableChange).not.toHaveBeenCalled();
  });

  it("shows the fallback once a damaged photo is found out, and its replacement after", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    await photo();
    truncateSync(at(UPLOAD), Math.floor(statSync(at(UPLOAD)).size / 2));
    /* Its header is whole, so the page can't tell yet. */
    await page();
    await expect(ask(copy(640))).rejects.toThrow();
    await expect(page()).rejects.toThrow();
    await vi.waitFor(() => expect(readableChange).toHaveBeenCalledTimes(1));

    await photo();
    await page();
    expect(await widthOf(await ask(copy(640)))).toBe(640);
    expect(readableChange).toHaveBeenCalledTimes(2);
  });

  it("has nothing written while a test reset holds writes, nor thinks the photo damaged", async () => {
    await photo();
    const resume = await pauseContentWrites(content);
    const { error } = await queueCopy(
      {
        srcPath: at(UPLOAD),
        resultPath: at(`transformed-images/${copy(640)}`),
        width: 640,
        quality: 75,
      },
      { urgent: true },
    );
    expect(error?.name).toBe("ContentWritesHeldError");
    expect(copiesOf(UPLOAD)).toEqual([]);
    resume();
    expect(await widthOf(await ask(copy(640)))).toBe(640);
  });
});

describe("the photo route", () => {
  it("makes a copy no page has asked for yet", async () => {
    await photo();
    expect(await widthOf(await ask(copy(256)))).toBe(256);
    expect(copiesOf(UPLOAD)).toEqual(names([256]));
  });

  it("serves the new photo when one was replaced under the same name", async () => {
    await photo();
    await widthOf(await ask(copy(828)));
    await photo(UPLOAD, 700, 700);
    expect(await widthOf(await ask(copy(828)))).toBe(700);
  });

  it("serves the copy that is there when the photo itself is not", async () => {
    await photo();
    await widthOf(await ask(copy(640)));
    rmSync(at(UPLOAD));
    expect(await widthOf(await ask(copy(640)))).toBe(640);
    await expect(ask(copy(750))).rejects.toThrow();
  });

  it("makes only what a page could name", async () => {
    await photo();
    await photo("uploads/other/pie/uploads/pie.jpg");
    for (const file of [
      copy(641),
      `${UPLOAD}/pie-w640q90.webp`,
      `${UPLOAD}/tart-w640q75.webp`,
      copy(640, "uploads/other/pie/uploads/pie.jpg"),
      copy(640, "uploads/recipe/../other/pie/uploads/pie.jpg"),
      copy(640, "uploads/recipe/pie/uploads/tart.jpg"),
    ]) {
      await expect(ask(file), file).rejects.toThrow();
    }
    expect(existsSync(at("transformed-images"))).toBe(false);
  });
});

describe("the photos a commit brought", () => {
  const CARD_WIDTHS = [128, 256, 384, ...PAGE_WIDTHS];

  async function repository() {
    const git = simpleGit(content);
    await git.init();
    await git.addConfig("user.name", "Test");
    await git.addConfig("user.email", "test@example.com");
    writeFileSync(at(".gitignore"), "/transformed-images\n");
    const commit = async () => {
      await git.add(".");
      await git.commit("content");
      return (await git.revparse(["HEAD"])).trim();
    };
    return { git, commit, first: await commit() };
  }

  it("have their copies made for recipes, plans and tags, and no others", async () => {
    const { commit, first } = await repository();
    const plan = "uploads/group/week/uploads/week.png";
    const tag = "uploads/tag-term/pies/uploads/Two pies.jpg";
    const uploads = [UPLOAD, plan, tag];
    for (const upload of uploads) await photo(upload, 300, 200);
    writeFileSync(at("uploads/recipe/pie/uploads/pie.mp4"), "video");
    await photo("uploads/page/about/uploads/about.jpg", 300, 200);
    await queueChangedPhotos(content, first, await commit());
    await vi.waitFor(
      () => {
        for (const upload of uploads) {
          expect(copiesOf(upload).sort()).toEqual(
            names(CARD_WIDTHS, path.parse(upload).name),
          );
        }
      },
      { timeout: 15_000 },
    );
    expect(readdirSync(at("transformed-images/uploads")).sort()).toEqual([
      "group",
      "recipe",
      "tag-term",
    ]);
    expect(
      readdirSync(at("transformed-images/uploads/recipe/pie/uploads")),
    ).toEqual(["pie.jpg"]);
  });

  it("are a renamed recipe's too, and not a deleted one's", async () => {
    const { git, commit } = await repository();
    await photo(UPLOAD, 300, 200);
    await photo("uploads/recipe/tart/uploads/tart.jpg", 300, 200);
    const from = await commit();
    await git.raw(["mv", "uploads/recipe/pie", "uploads/recipe/apple-pie"]);
    await git.raw(["rm", "-r", "uploads/recipe/tart"]);
    await queueChangedPhotos(content, from, await commit());
    await vi.waitFor(
      () =>
        expect(
          copiesOf("uploads/recipe/apple-pie/uploads/pie.jpg"),
        ).toHaveLength(CARD_WIDTHS.length),
      { timeout: 15_000 },
    );
    expect(readdirSync(at("transformed-images/uploads/recipe"))).toEqual([
      "apple-pie",
    ]);
  });

  it("don't stop anything when the commits can't be compared", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { first } = await repository();
    await queueChangedPhotos(content, null, first);
    expect(warn).not.toHaveBeenCalled();
    await queueChangedPhotos(content, "nope", first);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("are left to the pages of a server that waits", async () => {
    waitForCopies();
    const { commit, first } = await repository();
    await photo(UPLOAD, 300, 200);
    await queueChangedPhotos(content, first, await commit());
    expect(existsSync(at("transformed-images"))).toBe(false);
    /* As an export's build does. */
    await page();
    expect(copiesOf(UPLOAD)).toEqual(
      expect.arrayContaining(names(PAGE_WIDTHS)),
    );
    expect(
      readFileSync(at(`transformed-images/${copy(640)}`)).length,
    ).toBeGreaterThan(0);
  });
});
