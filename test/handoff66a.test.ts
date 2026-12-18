// @vitest-environment node
//
// 66a: the curator's hand-off (⌘K's and, since 66a, the homepage Ask's)
// offers the curator whenever its own intent guess — the rules `/curator`
// runs for `auto` (`guessAsk`, 51d) — names an intent other than the open
// loop's, and names that intent in the link (`?intent=`). Roger: the home
// search bar's Ask is "enough ui", so "plan …", "take … off" and "get …
// ready" must reach the curator too.

import { describe, expect, it } from "vitest";
import {
  curatorHref,
  curatorIntent,
  curatorOffers,
  curatorTakesEnter,
} from "../websites/recipe-website/editor/controller/agent/handoff";
import { readsLikeQuestion } from "../websites/recipe-website/editor/controller/ask/question";

describe("the hand-off offers what the curator's guess places", () => {
  it.each([
    ["plan dinners for the week", "plan"],
    ["take the eggs off my list", "shopping"],
    ["take the pernil off my Christmas plan", "plan"],
    ["get the pernil ready to cook", "ready"],
    ["find three pork shoulder braises I don't have yet", "online"],
    ["import a cassoulet recipe", "online"],
    ["feature the christmas cookies", "homepage"],
  ])("“%s” goes to the curator as %s", (text, intent) => {
    expect(curatorOffers(text)).toBe(true);
    expect(curatorIntent(text)).toBe(intent);
    expect(curatorHref(text)).toBe(
      `/curator?prompt=${encodeURIComponent(text)}&intent=${intent}`,
    );
    /* A request, not a question: Enter opens the curator. */
    expect(readsLikeQuestion(text)).toBe(false);
  });

  it("offers a page's import as before, with no intent (the loop's)", () => {
    expect(curatorOffers("import https://e.com/x")).toBe(true);
    expect(curatorIntent("import https://e.com/x")).toBeUndefined();
    expect(curatorHref("import https://e.com/x")).toBe(
      "/curator?prompt=import%20https%3A%2F%2Fe.com%2Fx",
    );
  });

  it("leaves a plain question with Ask", () => {
    for (const text of [
      "what's a substitute for buttermilk",
      "what warm drinks can I make tonight?",
      "christmas drinks",
      "something sour please",
      "pork shoulder",
    ]) {
      expect(curatorOffers(text), text).toBe(false);
      expect(curatorIntent(text), text).toBeUndefined();
    }
    expect(curatorHref("what's a substitute for buttermilk")).toBe(
      "/curator?prompt=what's%20a%20substitute%20for%20buttermilk",
    );
  });

  it("offers a question the guess places, but Enter stays Ask's (⌘K's rule)", () => {
    expect(curatorOffers("what can I make with lime")).toBe(true);
    expect(curatorIntent("what can I make with lime")).toBe("pantry");
    expect(readsLikeQuestion("what can I make with lime")).toBe(true);
  });

  it("never offers query syntax or a bare word", () => {
    expect(curatorOffers("import ")).toBe(false);
    expect(curatorOffers("plan")).toBe(false);
    expect(curatorOffers("plan tag:dinner")).toBe(false);
    expect(curatorIntent("plan -nuts dinners")).toBeUndefined();
  });
});

describe("Enter in the home Ask (66a review)", () => {
  it.each([
    ["christmas menu"],
    ["recipes with lime"],
    ["dinners for two"],
    ["what's a substitute for buttermilk"],
  ])("“%s” stays Ask's on Enter", (text) => {
    expect(curatorTakesEnter(text)).toBe(false);
  });

  it("still offers what the guess places, as a link", () => {
    expect(curatorOffers("christmas menu")).toBe(true);
    expect(curatorOffers("recipes with lime")).toBe(true);
    expect(curatorOffers("dinners for two")).toBe(true);
  });

  it.each([
    ["plan dinners for the week"],
    ["find two pork shoulder braises"],
    ["import https://e.com/x"],
    ["take the eggs off my list"],
    ["get the pernil ready to cook"],
  ])("“%s” goes to the curator on Enter", (text) => {
    expect(curatorTakesEnter(text)).toBe(true);
  });

  it("never for syntax or a bare word", () => {
    expect(curatorTakesEnter("plan")).toBe(false);
    expect(curatorTakesEnter("plan tag:dinner")).toBe(false);
  });
});
