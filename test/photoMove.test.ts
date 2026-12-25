import { afterEach, describe, expect, it } from "vitest";
import {
  inView,
  nearest,
  photoOf,
  recipeOf,
  watchPhotoMoves,
} from "../websites/recipe-website/common/photoMove/photoMove";

/*
 * The photo that moves between a card and its recipe
 * (`common/photoMove/photoMove.ts`): what is recognised, and what is left
 * alone. The moves themselves are `photo-move.spec.ts`'s, in a browser.
 */

const box = (left: number, top: number, width = 100, height = 150) => ({
  left,
  top,
  width,
  height,
});

describe("recipeOf", () => {
  it("reads a recipe's own page, and no page under it", () => {
    expect(recipeOf("/recipe/apple-pie")).toBe("apple-pie");
    expect(recipeOf("/recipe/apple-pie/")).toBe("apple-pie");
    expect(recipeOf("/recipe/cr%C3%AApes")).toBe("crêpes");
    expect(recipeOf("/recipe/apple-pie/edit")).toBeNull();
    expect(recipeOf("/recipes")).toBeNull();
    expect(recipeOf("/recipe/%E0%A4%A")).toBeNull();
  });
});

describe("photoOf", () => {
  it("is the same photo at every size, from a card or the page", () => {
    const key = "apple-pie/pie photo.jpg";
    for (const src of [
      "http://localhost:3019/image/uploads/recipe/apple-pie/uploads/pie%20photo.jpg/pie%20photo-w400q75.webp",
      "/image/uploads/recipe/apple-pie/uploads/pie%20photo.jpg/pie%20photo-w1920q75.webp",
      "/uploads/recipe/apple-pie/uploads/pie%20photo.jpg?v=2",
    ]) {
      expect(photoOf(src)).toEqual({ slug: "apple-pie", key });
    }
  });

  it("is no recipe's when it is a plan's own picture", () => {
    expect(
      photoOf("/image/uploads/group/feast/uploads/a.jpg/a-w400q75.webp"),
    ).toBeNull();
  });
});

describe("inView", () => {
  it("wants all of its width and half of its height", () => {
    expect(inView(box(0, 0), 400, 800)).toBe(true);
    expect(inView(box(0, -70), 400, 800)).toBe(true);
    expect(inView(box(0, -80), 400, 800)).toBe(false);
    expect(inView(box(0, 730), 400, 800)).toBe(false);
    expect(inView(box(350, 0), 400, 800)).toBe(false);
    expect(inView(box(0, 0, 0, 0), 400, 800)).toBe(false);
  });
});

describe("nearest", () => {
  it("is the card that was opened, among several of its recipe", () => {
    const strip = { box: box(10, 20, 56, 56) };
    const grid = { box: box(12, 500) };
    expect(nearest([strip, grid], grid.box)).toBe(grid);
    expect(nearest([strip, grid], strip.box)).toBe(strip);
    expect(nearest([strip, grid], null)).toBe(strip);
    expect(nearest([], strip.box)).toBeUndefined();
  });
});

describe("a browser that can't move it", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    history.replaceState(null, "", "/");
  });

  it("shows the page as it always did", () => {
    /* jsdom has no `Element.animate`. */
    expect("animate" in document.body).toBe(false);
    window.matchMedia ??= (() => ({ matches: false })) as never;
    const moves = watchPhotoMoves(window);
    document.body.innerHTML = `<a href="/recipe/pie"><img src="/uploads/recipe/pie/uploads/pie.jpg"></a>`;
    const link = document.querySelector("a")!;
    link.addEventListener("click", (event) => event.preventDefault());
    link.querySelector("img")!.click();
    history.pushState(null, "", "/recipe/pie");
    document.body.innerHTML = `<img data-recipe-photo="pie" src="/uploads/recipe/pie/uploads/pie.jpg">`;
    moves.arrived();
    expect(document.querySelector("[data-photo-move]")).toBeNull();
    expect(document.querySelectorAll("img")).toHaveLength(1);
    moves.stop();
  });
});
