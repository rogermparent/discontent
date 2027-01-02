import { afterEach, describe, expect, it, vi } from "vitest";

/* A photo drawn from the library, by its address alone (72a). */
async function srcSetOf(widest: string) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_EVERY_PHOTO_WIDTH", widest);
  const { photoProps } =
    await import("../websites/recipe-website/common/components/LibraryPages/photos");
  return photoProps({
    of: "recipe",
    slug: "pie",
    image: "pie.jpg",
    alt: "",
    width: 580,
    height: 450,
    sizes: "100vw",
  }).srcSet;
}

describe("a photo drawn from the library", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("never asks the public site for a width only some photos have", async () => {
    const srcSet = await srcSetOf("1200");
    expect(srcSet).toContain("pie-w1200q75.webp 1920w");
    expect(srcSet).not.toContain("-w1920");
  });

  it("asks the editor for any", async () => {
    expect(await srcSetOf("")).toContain("pie-w1920q75.webp 1920w");
  });
});
