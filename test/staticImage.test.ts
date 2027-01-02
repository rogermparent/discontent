// @vitest-environment node
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getStaticImageProps } from "../packages/next-static-image/src";

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "static-image-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A photo as a phone writes it: on its side, marked to be turned. */
async function sidewaysPhoto(file: string) {
  const width = 900;
  const height = 1600;
  const upright = await sharp({
    create: { width, height, channels: 3, background: "#0000ff" },
  })
    .composite([
      {
        input: {
          create: {
            width,
            height: height / 2,
            channels: 3,
            background: "#ff0000",
          },
        },
        top: 0,
        left: 0,
      },
    ])
    .png()
    .toBuffer();
  await sharp(upright)
    .rotate(270)
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toFile(file);
}

const plainPhoto = (file: string, width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#884422" } })
    .jpeg()
    .toFile(file);

async function transform(file: string, everyPhotoWidth?: number) {
  const { props } = await getStaticImageProps(
    {
      srcPath: file,
      localOutputDirectory: path.join(root, "out"),
      everyPhotoWidth,
    },
    {
      src: "/uploads/recipe/pie/uploads/pie.jpg",
      alt: "",
      width: 580,
      height: 450,
      sizes: "100vw",
    },
  );
  return props;
}
const directory = () =>
  path.join(root, "out/uploads/recipe/pie/uploads/pie.jpg");
const variant = (width: number) =>
  path.join(directory(), `pie-w${width}q75.webp`);
const sizeOf = async (width: number) => {
  /* From the bytes: `sharp` may remember a path it has read before. */
  const bytes = readFileSync(variant(width));
  const { width: w, height: h } = await sharp(bytes).metadata();
  return [w, h];
};

describe("a photo's widths", () => {
  it("stand a phone's portrait photo upright", async () => {
    const file = path.join(root, "phone.jpg");
    await sidewaysPhoto(file);
    await transform(file);
    expect(await sizeOf(640)).toEqual([640, 1138]);
    const { data, info } = await sharp(variant(640))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixel = (y: number) => {
      const at = (y * info.width + 320) * info.channels;
      return [data[at], data[at + 2]];
    };
    const [topRed, topBlue] = pixel(30);
    const [bottomRed, bottomBlue] = pixel(info.height - 30);
    expect(topRed).toBeGreaterThan(topBlue + 100);
    expect(bottomBlue).toBeGreaterThan(bottomRed + 100);
  });

  it("are each as wide as they say, or as the photo is", async () => {
    const file = path.join(root, "small.jpg");
    await plainPhoto(file, 800, 600);
    await transform(file);
    /* Every file there is a finished width: nothing half-made is left. */
    const widths = readdirSync(directory()).map((name) =>
      Number(/^pie-w(\d+)q75\.webp$/.exec(name)?.[1]),
    );
    expect(widths).toEqual(expect.arrayContaining([640, 1200, 1920]));
    for (const width of widths) {
      const wide = Math.min(width, 800);
      expect(await sizeOf(width), String(width)).toEqual([
        wide,
        Math.round(wide * 0.75),
      ]);
    }
  });

  it("leave out a wider one that would be the same again, where files count", async () => {
    /* 580 is Next trying the loader out, in development alone. */
    const widthsOf = () =>
      readdirSync(directory())
        .map((name) => Number(/-w(\d+)q/.exec(name)?.[1]))
        .filter((width) => width !== 580)
        .sort((a, b) => a - b);
    const file = path.join(root, "pie.jpg");
    await plainPhoto(file, 800, 600);
    const { srcSet, src } = await transform(file, 1200);
    expect(widthsOf()).toEqual([640, 750, 828, 1080, 1200]);
    /* A big screen still asks for its width, and gets all there is. */
    expect(srcSet).toContain("pie-w1200q75.webp 1920w");
    expect(src).toMatch(/pie-w1200q75\.webp$/);

    /* A photo wider than that has the next one up too, and no further. */
    await plainPhoto(file, 1600, 1200);
    expect((await transform(file, 1200)).srcSet).toContain(
      "pie-w1920q75.webp 3840w",
    );
    expect(widthsOf()).toEqual([640, 750, 828, 1080, 1200, 1920]);
    expect(await sizeOf(1920)).toEqual([1600, 1200]);
  });

  it("are made once", async () => {
    const file = path.join(root, "pie.jpg");
    await plainPhoto(file, 800, 600);
    await transform(file);
    const first = statSync(variant(640));
    await transform(file);
    expect(statSync(variant(640)).ino).toBe(first.ino);
  });

  it("are made again when the photo is replaced, even by an older file", async () => {
    const file = path.join(root, "pie.jpg");
    await plainPhoto(file, 800, 600);
    await transform(file);
    const older = path.join(root, "older.jpg");
    await plainPhoto(older, 700, 700);
    copyFileSync(older, file);
    utimesSync(file, new Date("2020-01-01"), new Date("2020-01-01"));
    await transform(file);
    expect(await sizeOf(1200)).toEqual([700, 700]);
  });

  it("replace what the first maker left, which is newer than the photo", async () => {
    const file = path.join(root, "pie.jpg");
    await plainPhoto(file, 800, 600);
    mkdirSync(directory(), { recursive: true });
    await sharp(file).resize({ width: 640 }).webp().toFile(variant(1200));
    expect(await sizeOf(1200)).toEqual([640, 480]);
    await transform(file);
    expect(await sizeOf(1200)).toEqual([800, 600]);
  });
});
