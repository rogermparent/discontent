// @vitest-environment node
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { qrCode, qrPath } from "../websites/recipe-website/common/util/qr";

const grid = (text: string) => {
  const code = qrCode(text)!;
  return {
    ...code,
    sha256: createHash("sha256")
      .update(
        code.modules
          .map((row) => row.map((dark) => (dark ? "1" : "0")).join(""))
          .join("\n"),
      )
      .digest("hex"),
  };
};

describe("qrCode", () => {
  /*
   * Each hash is of the grid python-qrcode 8 draws for the same text, version,
   * level and mask: an encoder of someone else's, module for module. Every
   * version was also read back with ZXing when this was written.
   */
  it.each([
    [
      "https://recipes.example.com/menu#d=negroni",
      3,
      "M",
      "a60fe0e69fa7dc92b2ffeacfa218825ebc28b226ab044cee6a2e0655b3fefa04",
    ],
    [
      "https://recipes.example.com/menu#t=New+Year's+Eve&d=negroni,gimlet,french-75,aperol-spritz,espresso-martini,virgin-mojito&a=Beer,+wine",
      6,
      "L",
      "e5b14b21c4c323a86ccda9a70e3e6c75fffd17c6f6849ae07c47e1ad75d138dc",
    ],
    [
      `crème de cassis · ${"abcdefghij".repeat(60)}`,
      17,
      "L",
      "64300e98b508703b2e0dfc9b6b41d69db1627154d764a6be0554a46f7e3517f8",
    ],
  ])("draws what another encoder does: %s", (text, version, level, sha256) => {
    expect(grid(text)).toMatchObject({
      version,
      level,
      size: version * 4 + 17,
      sha256,
    });
  });

  it("is as fine as it must be, and as sturdy as that allows", () => {
    expect(grid("a")).toMatchObject({ version: 1, level: "H" });
    /* The most a version 1 and a version 40 hold, and one byte more. */
    expect(grid("a".repeat(17))).toMatchObject({ version: 1, level: "L" });
    expect(grid("a".repeat(18)).version).toBe(2);
    expect(grid("a".repeat(2953)).version).toBe(40);
    expect(qrCode("a".repeat(2954))).toBeNull();
  });

  it("draws one path with the quiet zone around it", () => {
    const path = qrPath(qrCode("a")!);
    /* The top left finder's first row: seven dark modules, four in. */
    expect(path.startsWith("M4 4h7v1h-7z")).toBe(true);
    expect(path).toMatch(/^(?:M\d+ \d+h\d+v1h-\d+z)+$/);
  });
});
