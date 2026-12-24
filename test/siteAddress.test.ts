// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  absoluteUrl,
  readSiteAddress,
  requireUsableSiteAddress,
  siteAddress,
} from "../websites/recipe-website/common/config/siteAddress";
import { exportBuildEnv } from "../websites/recipe-website/editor/controller/exportEnv";

afterEach(() => vi.unstubAllEnvs());

describe("the public site's address", () => {
  it("takes an address as people type it", () => {
    for (const typed of [
      "recipes.example.com",
      " https://recipes.example.com/ ",
      "HTTPS://Recipes.Example.com",
    ]) {
      expect(readSiteAddress(typed)).toEqual({
        address: "https://recipes.example.com",
      });
    }
  });

  it("refuses one only this machine or network can open", () => {
    for (const typed of [
      "http://localhost:3000",
      "localhost",
      "https://127.0.0.1",
      "192.168.1.20:3000",
      "https://[::1]:3000",
      "pi",
      "pi.local",
    ]) {
      expect(readSiteAddress(typed).problem, typed).toMatch(/this network/);
    }
  });

  it("refuses http, a page's address and words", () => {
    expect(readSiteAddress("http://recipes.example.com").problem).toMatch(
      /https/,
    );
    expect(readSiteAddress("recipes.example.com/recipe/pie").problem).toMatch(
      /alone/,
    );
    expect(readSiteAddress("my recipe site").problem).toMatch(/not a web/);
  });

  it("is baked in from the setting", async () => {
    const env = await exportBuildEnv(
      { siteAddress: "https://recipes.example.com" },
      async () => [],
    );
    expect(env.ROOT_URL).toBe("https://recipes.example.com");
    expect(await exportBuildEnv({}, async () => [])).not.toHaveProperty(
      "ROOT_URL",
    );
  });

  it("makes paths whole, and leaves them alone when it isn't known", () => {
    vi.stubEnv("ROOT_URL", "");
    expect(siteAddress()).toBeUndefined();
    expect(absoluteUrl("/image/a.webp")).toBe("/image/a.webp");
    vi.stubEnv("ROOT_URL", "https://recipes.example.com/");
    expect(absoluteUrl("/image/a.webp")).toBe(
      "https://recipes.example.com/image/a.webp",
    );
    expect(absoluteUrl("https://elsewhere.example/a")).toBe(
      "https://elsewhere.example/a",
    );
  });

  it("stops a public build that names this machine", () => {
    vi.stubEnv("ROOT_URL", "http://localhost:3000");
    expect(siteAddress()).toBeUndefined();
    expect(requireUsableSiteAddress).toThrow(/ROOT_URL.*localhost/);
    vi.stubEnv("ROOT_URL", "");
    expect(requireUsableSiteAddress).not.toThrow();
  });
});
