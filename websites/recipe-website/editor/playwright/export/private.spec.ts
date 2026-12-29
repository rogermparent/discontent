import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { test, expect } from "@playwright/test";

/*
 * What the cook keeps for themself never reaches the public site: the Made it
 * log, its notes and photos (72c), and how a plan went (72b). `export-pwa`
 * has one of each under `cooked/`; this reads every file of the built site.
 */
const OUT = resolve(__dirname, "..", "..", "test-export", "out");
const COOKED = resolve(OUT, "..", "content", "cooked");
const NOTE = "PRIVATE-DIARY-NOTE";
const PHOTO = "01m9x7c4e8r2v6t0q3w5y7a9bc";

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : [join(dir, entry.name)],
  );
}

test.describe("The cook's own diary", () => {
  test("no file of the public site has any of it", () => {
    /* It is in the content the site was built from. */
    const kept = files(COOKED);
    const photos = kept.filter((file) => file.endsWith(".webp"));
    expect(photos).toHaveLength(2);
    expect(kept.some((file) => readFileSync(file, "utf8").includes(NOTE))).toBe(
      true,
    );

    const site = files(OUT);
    expect(site.length).toBeGreaterThan(50);
    const bytes = photos.map((file) => readFileSync(file));
    const leaks = site.filter((file) => {
      const path = relative(OUT, file);
      if (path.includes(PHOTO) || /(^|\/)(cooked|made)(\/|\.|$)/.test(path)) {
        return true;
      }
      const data = readFileSync(file);
      return (
        data.includes(NOTE) ||
        data.includes(PHOTO) ||
        bytes.some((photo) => data.equals(photo))
      );
    });
    expect(leaks.map((file) => relative(OUT, file))).toEqual([]);
  });

  test("its pages are not there", async ({ request }) => {
    for (const path of [
      "/made",
      `/made/photo/${PHOTO}.webp`,
      `/cooked/photos/${PHOTO}.webp`,
      `/image/cooked/photos/${PHOTO}.webp`,
      "/cooked/plans/week-of-oct-19.json",
    ]) {
      expect((await request.get(path)).status(), path).toBe(404);
    }
    const plan = await (await request.get("/group/week-of-oct-19")).text();
    expect(plan).toContain("Week of Oct 19");
    /* The answers in `cooked/plans/`, and the questions. */
    expect(/How did it go|"answer/.test(plan)).toBe(false);
  });
});
