// @vitest-environment node
//
// 65h: sharing a recipe to the installed editor opens `/share` with the
// share's `title`, `text` and `url`. The link is the first http(s) URL in
// `url`, then `text` (where Android usually puts it), then `title`, with a
// sentence's trailing punctuation left off; no link sends what was shared
// to the import page as words. The route answers a redirect with a path —
// nothing fetched, nothing written.

import { describe, expect, it } from "vitest";

import {
  SHARED_ENCODED_MAX,
  capShared,
  firstHttpUrl,
  shareDestination,
  sharedLink,
  sharedWords,
} from "../websites/recipe-website/editor/src/pwa/shareTarget";

const { GET: shareRoute, POST: sharePost } =
  await import("../websites/recipe-website/editor/src/app/share/route");

describe("a shopping list shared into the app", () => {
  const HASH = "t=Cabin&a=Produce&i=4+lemons&i=%C2%BD+lb+plums&n=2";
  const page = `/shopping/receive?add=${encodeURIComponent(HASH)}`;

  it("goes to the page that adds it, whichever site it is from", () => {
    expect(
      shareDestination({ url: `https://recipes.example.com/list#${HASH}` }),
    ).toBe(page);
    expect(
      shareDestination({
        title: "Cabin",
        text: `Cabin\nhttps://other.example/list.html#${HASH}`,
      }),
    ).toBe(page);
  });

  it("is not any page called list, nor one with no lines", () => {
    for (const url of [
      "https://cook.example/list",
      "https://cook.example/list#top",
      `https://cook.example/recipes/shortlist#${HASH}`,
    ]) {
      expect(shareDestination({ url })).toBe(
        `/new-recipe?import=${encodeURIComponent(url)}`,
      );
    }
  });
});

describe("sharedLink (65h)", () => {
  it("takes the url param first", () => {
    expect(
      sharedLink({
        url: "https://cook.example/chili",
        text: "Look https://other.example/x",
      }),
    ).toBe("https://cook.example/chili");
  });

  it("finds the link inside the text, as Android sends it", () => {
    expect(
      sharedLink({
        title: "Best Chili",
        text: "Check out this recipe! https://www.cook.example/best-chili/?utm_source=share",
      }),
    ).toBe("https://www.cook.example/best-chili/?utm_source=share");
    /* YouTube's share: the title, then the link on its own line. */
    expect(
      sharedLink({
        text: "Perfect Focaccia\nhttps://youtu.be/abc123?si=xyz",
      }),
    ).toBe("https://youtu.be/abc123?si=xyz");
  });

  it("falls back to the title, and skips a url param that holds no link", () => {
    expect(
      sharedLink({ url: "not a link", title: "Soup http://soup.example/a" }),
    ).toBe("http://soup.example/a");
  });

  it("leaves a sentence's punctuation and an unopened bracket off", () => {
    expect(firstHttpUrl("Try this: https://cook.example/a.")).toBe(
      "https://cook.example/a",
    );
    expect(firstHttpUrl("(see https://cook.example/a)")).toBe(
      "https://cook.example/a",
    );
    expect(firstHttpUrl("“https://cook.example/a”,")).toBe(
      "https://cook.example/a",
    );
    /* A bracket the URL opened stays. */
    expect(firstHttpUrl("https://en.example/wiki/Chili_(food)")).toBe(
      "https://en.example/wiki/Chili_(food)",
    );
  });

  it("takes only http and https, and the first of several", () => {
    expect(firstHttpUrl("ftp://files.example/a")).toBeUndefined();
    expect(firstHttpUrl("javascript:alert(1)")).toBeUndefined();
    expect(firstHttpUrl("mailto:me@example.com")).toBeUndefined();
    expect(
      firstHttpUrl("one https://a.example/1 two https://b.example/2"),
    ).toBe("https://a.example/1");
    expect(sharedLink({})).toBeUndefined();
    expect(sharedLink({ text: null, url: null, title: null })).toBeUndefined();
  });
});

describe("shareDestination (65h)", () => {
  it("opens the import with the link filled in", () => {
    expect(
      shareDestination({ text: "Yum https://cook.example/a?b=1&c=2" }),
    ).toBe(
      `/new-recipe?import=${encodeURIComponent("https://cook.example/a?b=1&c=2")}`,
    );
  });

  it("sends the words when there is no link, and nothing when nothing came", () => {
    expect(
      shareDestination({ title: "Grandma's soup", text: "2 cups stock…" }),
    ).toBe(
      `/new-recipe?shared=${encodeURIComponent("Grandma's soup\n\n2 cups stock…")}`,
    );
    expect(shareDestination({})).toBe("/new-recipe");
    expect(shareDestination({ title: "  ", text: "" })).toBe("/new-recipe");
  });

  it("keeps the words short enough for an address", () => {
    expect(
      sharedWords({ text: "a".repeat(SHARED_ENCODED_MAX + 50) }),
    ).toHaveLength(SHARED_ENCODED_MAX);
    /* The title said once when the text already holds it. */
    expect(sharedWords({ title: "Soup", text: "Soup: 2 cups stock" })).toBe(
      "Soup: 2 cups stock",
    );
  });

  it("never cuts an emoji in half (review: a URIError, a 500)", () => {
    /* The cut falls inside the pair: 1,999 encoded, then 12 for the emoji. */
    const text = "a".repeat(SHARED_ENCODED_MAX - 1) + "😀 more";
    const capped = capShared(text);
    expect(capped).toBe("a".repeat(SHARED_ENCODED_MAX - 1));
    expect(() => encodeURIComponent(capped)).not.toThrow();
    expect(() => shareDestination({ text })).not.toThrow();
    /* An emoji that fits is kept whole; a lone surrogate is dropped. */
    expect(capShared("soup 😀")).toBe("soup 😀");
    expect(capShared("soup \ud83d")).toBe("soup ");
    const route = shareRoute(
      new Request(`http://editor/share?text=${encodeURIComponent(text)}`),
    );
    expect(route.status).toBe(303);
  });

  it("caps the encoded length, so the signed-out return fits a request (review: a 431)", () => {
    /* 4,000 accented characters: 24,000 encoded before the cap. */
    const words = sharedWords({ text: "é".repeat(4000) });
    expect(encodeURIComponent(words).length).toBeLessThanOrEqual(
      SHARED_ENCODED_MAX,
    );
    const destination = shareDestination({ text: "é".repeat(4000) });
    /* `/login`'s callback carries the address encoded once more. */
    const login = `/login?redirectTo=${encodeURIComponent(destination)}`;
    expect(login.length).toBeLessThan(8 * 1024);
    expect(capShared("😀".repeat(1000))).toHaveLength(
      Math.floor(SHARED_ENCODED_MAX / 12) * 2,
    );
  });
});

describe("GET /share (65h)", () => {
  it("redirects to the import with a path, never fetching", async () => {
    const response = shareRoute(
      new Request(
        "http://editor/share?title=Chili&text=" +
          encodeURIComponent("Look! https://cook.example/chili"),
      ),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      `/new-recipe?import=${encodeURIComponent("https://cook.example/chili")}`,
    );
  });

  it("sends a share with no link to the import page with its words", async () => {
    const response = shareRoute(
      new Request("http://editor/share?text=" + encodeURIComponent("no link")),
    );
    expect(response.headers.get("location")).toBe(
      "/new-recipe?shared=no%20link",
    );
  });
});

describe("POST /share, with no service worker to answer it", () => {
  /** As a server hears it: the form's bytes, and how many. */
  async function post(form: FormData) {
    const body = new Request("http://editor/share", {
      method: "POST",
      body: form,
    });
    const bytes = await body.arrayBuffer();
    const response = await sharePost(
      new Request("http://editor/share", {
        method: "POST",
        headers: {
          "content-type": body.headers.get("content-type")!,
          "content-length": String(bytes.byteLength),
        },
        body: bytes,
      }),
    );
    expect(response.status).toBe(303);
    return response.headers.get("location");
  }
  const photo = (bytes: number) =>
    new File([new Uint8Array(bytes)], "card.jpg", { type: "image/jpeg" });

  it("takes a link as the GET does", async () => {
    const form = new FormData();
    form.set("text", "Look! https://cook.example/chili");
    form.append("photos", photo(10));
    expect(await post(form)).toBe(
      `/new-recipe?import=${encodeURIComponent("https://cook.example/chili")}`,
    );
  });

  it("says a photo was lost, small or too big to read", async () => {
    for (const size of [10, 200_000]) {
      const form = new FormData();
      form.append("photos", photo(size));
      expect(await post(form)).toBe("/new-recipe?photos=lost");
    }
    const bare = await sharePost(
      new Request("http://editor/share", { method: "POST" }),
    );
    expect(bare.headers.get("location")).toBe("/new-recipe?photos=lost");
  });
});
