// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  MENU_DRINK_LIMIT,
  menuHash,
  menuUrl,
  readMenuHash,
  type DrinkMenu,
} from "../websites/recipe-website/common/util/menuLink";

const menu: DrinkMenu = {
  title: "New Year's Eve & after",
  also: "Beer, wine + sparkling water: help yourself",
  drinks: [
    { slug: "negroni" },
    { slug: "my-new-drink", name: "Ana's “50%” Punch, hot: 2 ways" },
    { slug: "french-75" },
  ],
};

describe("the menu's link", () => {
  it("holds the whole menu after the #, and reads back the same", () => {
    const url = menuUrl("https://recipes.example.com/", menu);
    expect(url.startsWith("https://recipes.example.com/menu#t=New+Year")).toBe(
      true,
    );
    /* Nothing of it is in what the host is sent. */
    expect(new URL(url).search).toBe("");
    expect(new URL(url).pathname).toBe("/menu");
    expect(readMenuHash(new URL(url).hash)).toEqual(menu);
  });

  it("stays short: slugs and plain words are written as they are", () => {
    expect(
      menuHash({
        title: "Friday",
        also: "Beer, wine",
        drinks: [{ slug: "negroni" }, { slug: "gimlet" }],
      }),
    ).toBe("t=Friday&d=negroni,gimlet&a=Beer,+wine");
    expect(menuHash({ title: " ", also: "", drinks: [] })).toBe("");
  });

  it("reads a link an app has percent-encoded, or cut", () => {
    expect(readMenuHash("#t=Friday&d=negroni:Negroni%2Cgimlet").drinks).toEqual(
      [{ slug: "negroni", name: "Negroni,gimlet" }],
    );
    expect(readMenuHash("#d=negroni,my-drink%3AMine").drinks).toEqual([
      { slug: "negroni" },
      { slug: "my-drink", name: "Mine" },
    ]);
    expect(readMenuHash("#t=100%&d=neg")).toEqual({
      title: "",
      also: "",
      drinks: [{ slug: "neg" }],
    });
  });

  it("drops what is no slug, repeats, and what is past the limit", () => {
    const { drinks } = readMenuHash(
      `d=../recipes,%2e%2e%2fsearch,negroni,negroni,-x,${Array.from({ length: 60 }, (_, i) => `d${i}`).join(",")}`,
    );
    expect(drinks[0]).toEqual({ slug: "negroni" });
    expect(drinks).toHaveLength(MENU_DRINK_LIMIT);
    expect(drinks.every(({ slug }) => /^[a-z0-9]+$/.test(slug))).toBe(true);
    expect(readMenuHash("")).toEqual({ title: "", also: "", drinks: [] });
  });
});
