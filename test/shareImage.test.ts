// @vitest-environment node
import { mkdtempSync, readdirSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getShareImage } from "../packages/next-static-image/src/shareImage";
import { isWanted } from "../websites/recipe-website/export/scripts/trim-images.mjs";

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "share-image-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A photo whose top half is red and bottom half blue, stored as told. */
async function photo(
  name: string,
  { width = 2000, height = 1500, orientation = 1 } = {},
) {
  const file = path.join(root, name);
  const half = Math.round(height / 2);
  const upright = await sharp({
    create: { width, height, channels: 3, background: "#0000ff" },
  })
    .composite([
      {
        input: {
          create: { width, height: half, channels: 3, background: "#ff0000" },
        },
        top: 0,
        left: 0,
      },
    ])
    .png()
    .toBuffer();
  /* Orientation 6: the sensor's rows are turned a quarter left of upright. */
  await sharp(upright)
    .rotate(orientation === 6 ? 270 : 0)
    .withMetadata({ orientation })
    .jpeg()
    .toFile(file);
  return file;
}

const share = (srcPath: string, image = path.basename(srcPath)) =>
  getShareImage({
    srcPath,
    localOutputDirectory: path.join(root, "out"),
    src: `/uploads/recipe/pie/uploads/${image}`,
  });

const fileOf = (src: string) =>
  path.join(root, "out", ...src.split("/").slice(2).map(decodeURIComponent));

describe("a shared link's picture", () => {
  it("is a 1200 by 630 JPEG", async () => {
    const made = await share(await photo("pie.jpg"));
    expect(made).toEqual({
      src: "/image/uploads/recipe/pie/uploads/pie.jpg/pie-share1.jpg",
      width: 1200,
      height: 630,
    });
    const { format, width, height } = await sharp(fileOf(made.src)).metadata();
    expect({ format, width, height }).toEqual({
      format: "jpeg",
      width: 1200,
      height: 630,
    });
  });

  it("stands a phone's portrait photo upright", async () => {
    const made = await share(
      await photo("phone.jpg", { width: 1500, height: 2000, orientation: 6 }),
    );
    const { data, info } = await sharp(fileOf(made.src))
      .raw()
      .toBuffer({ resolveWithObject: true });
    const pixel = (x: number, y: number) =>
      [...data.subarray((y * info.width + x) * info.channels)].slice(0, 3);
    const [topRed, , topBlue] = pixel(600, 20);
    const [bottomRed, , bottomBlue] = pixel(600, 610);
    expect(topRed).toBeGreaterThan(topBlue + 100);
    expect(bottomBlue).toBeGreaterThan(bottomRed + 100);
  });

  it("never enlarges a small photo", async () => {
    const made = await share(
      await photo("small.jpg", { width: 400, height: 400 }),
    );
    expect([made.width, made.height]).toEqual([400, 210]);
    const { width, height } = await sharp(fileOf(made.src)).metadata();
    expect([width, height]).toEqual([400, 210]);
  });

  it("escapes a file name, and leaves only the finished file", async () => {
    const file = await photo("pie #1 & crust?.jpg");
    const [made] = await Promise.all([share(file), share(file)]);
    expect(made.src).toMatch(/\/pie%20%231%20%26%20crust%3F-share1\.jpg$/);
    expect(readdirSync(path.dirname(fileOf(made.src)))).toHaveLength(1);
  });

  it("is made again when the photo is replaced", async () => {
    const file = await photo("pie.jpg", { width: 400, height: 400 });
    const old = await share(file);
    utimesSync(fileOf(old.src), new Date(0), new Date(1000));
    await photo("pie.jpg");
    const made = await share(file);
    expect((await sharp(fileOf(made.src)).metadata()).width).toBe(1200);
  });

  it("stays in a published build while its photo does", async () => {
    const { src } = await share(await photo("pie.jpg"));
    const inImages = src.replace(/^\/image\//, "");
    const build = { widths: new Set([640]), named: { photos: new Map() } };
    expect(isWanted(inImages, { ...build, isThere: () => true })).toBe(true);
    expect(isWanted(inImages, { ...build, isThere: () => false })).toBe(false);
    for (const other of ["-share0.jpg", "-share1.jpg.1234-ab.partial"]) {
      const name = inImages.replace("-share1.jpg", other);
      expect(isWanted(name, { ...build, isThere: () => true })).toBe(false);
    }
    /* A copy the editor was still making. */
    const copy = inImages.replace("-share1.jpg", "-w640q75.webp");
    expect(isWanted(copy, { ...build, isThere: () => true })).toBe(true);
    expect(
      isWanted(`${copy}.1234-ab.partial`, { ...build, isThere: () => true }),
    ).toBe(false);
  });
});
