/**
 * The "Save recipe" bookmark: what it does on a page, what the editor's
 * receiving page accepts from it, and what is cut off the page in the
 * browser. The server's side is `clipImport.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bookmarkAddress,
  clipScript,
} from "../websites/recipe-website/editor/src/clip/bookmark";
import {
  CLIP_KIND,
  CLIP_READY,
  CLIP_URL_MAX,
  readClip,
  readPastedClip,
} from "../websites/recipe-website/editor/src/clip/message";
import { trimPage } from "../websites/recipe-website/editor/src/clip/trimPage";
import { clipAddress } from "../websites/recipe-website/editor/controller/clipAddress";

const EDITOR = "https://editor.test";

describe("the bookmark", () => {
  let tab: { closed: boolean; postMessage: ReturnType<typeof vi.fn> };
  let open: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    tab = { closed: false, postMessage: vi.fn() };
    open = vi.fn(() => tab);
    vi.stubGlobal("open", open);
    window.open = open as unknown as typeof window.open;
    document.body.innerHTML = "<h1>Pear Tart</h1>";
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  const press = () =>
    new Function(
      decodeURIComponent(bookmarkAddress(EDITOR).slice("javascript:".length)),
    )();
  const say = (init: Partial<MessageEventInit>) => {
    const event = new MessageEvent("message", {
      data: { kind: CLIP_READY },
      origin: EDITOR,
      ...init,
    });
    /* jsdom takes only real windows as a source. */
    Object.defineProperty(event, "source", {
      value: "source" in init ? init.source : tab,
    });
    window.dispatchEvent(event);
  };

  it("opens the editor and hands it the page, once that tab says it is there", () => {
    press();
    expect(open).toHaveBeenCalledWith(`${EDITOR}/new-recipe/clip`, "_blank");
    expect(tab.postMessage).not.toHaveBeenCalled();
    say({});
    expect(tab.postMessage).toHaveBeenCalledTimes(1);
    const [message, target] = tab.postMessage.mock.calls[0];
    /* To the editor's address and no other. */
    expect(target).toBe(EDITOR);
    expect(message).toMatchObject({ kind: CLIP_KIND, url: location.href });
    expect(message.html).toContain("Pear Tart");
  });

  it("answers no other window, site or word", () => {
    press();
    say({ origin: "https://evil.test" });
    say({ source: window as never });
    say({ data: { kind: "hello" } });
    say({ data: null });
    expect(tab.postMessage).not.toHaveBeenCalled();
  });

  it("offers to copy the page where the site keeps its tabs apart", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    press();
    tab.closed = true;
    vi.advanceTimersByTime(800);
    const button = [...document.querySelectorAll("button")].find(
      (one) => one.textContent === "Copy this page",
    )!;
    button.click();
    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = readPastedClip(
      (writeText.mock.calls[0] as unknown as [string])[0].replace(
        JSON.stringify(location.href),
        '"https://food.test/tart"',
      ),
    );
    expect(copied.clip?.html).toContain("Pear Tart");
    /* Its own box is no part of the page. */
    expect(copied.clip?.html).not.toContain("Copy this page");
  });

  it("stops watching once the page is handed over", () => {
    press();
    say({});
    tab.closed = true;
    vi.advanceTimersByTime(5_000);
    expect(document.querySelector("button")).toBeNull();
  });

  it("is made for a web address only, quoted into the script", () => {
    expect(() => clipScript("javascript:alert(1)")).toThrow();
    expect(clipScript('https://editor.test/"+alert(1)+"')).not.toContain(
      "alert(1)",
    );
  });
});

describe("what the receiving page accepts", () => {
  const good = {
    kind: CLIP_KIND,
    url: "https://food.test/tart",
    html: "<p>Tart</p>",
  };

  it("a page from the site it says it is on", () => {
    expect(readClip(good, "https://food.test").clip).toEqual({
      url: good.url,
      html: good.html,
    });
  });

  it.each([
    ["another site's page", good, "https://evil.test"],
    ["an opaque origin", good, "null"],
    ["no kind", { ...good, kind: "x" }, "https://food.test"],
    ["no html", { ...good, html: "" }, "https://food.test"],
    ["html that isn't text", { ...good, html: { a: 1 } }, "https://food.test"],
    ["a script address", { ...good, url: "javascript:alert(1)" }, undefined],
    ["a file", { ...good, url: "file:///etc/passwd" }, undefined],
    [
      "an endless address",
      { ...good, url: `https://food.test/${"a".repeat(CLIP_URL_MAX)}` },
      "https://food.test",
    ],
    ["nothing", null, "https://food.test"],
  ])("refuses %s", (_name, data, origin) => {
    const reading = readClip(data, origin);
    expect(reading.clip).toBeUndefined();
    expect(reading.problem).toBeTruthy();
  });

  it("refuses a paste that isn't a copied page", () => {
    expect(readPastedClip("2 cups flour").problem).toBeTruthy();
    expect(readPastedClip("null").problem).toBeTruthy();
    expect(readPastedClip(JSON.stringify(good)).clip?.url).toBe(good.url);
  });
});

describe("trimPage", () => {
  const LD = `<script type="application/ld+json">{"@type":"Recipe","name":"Tart"}</script>`;
  const PAGE = `<!doctype html><html><head><title>Tart</title>
    <meta property="og:image" content="https://food.test/tart.jpg">
    <meta name="csrf-token" content="SECRET-csrf">
    <link rel="canonical" href="https://food.test/tart">
    <link rel="stylesheet" href="/a.css">
    <script>window.session="SECRET-session"</script></head>
    <body class="logged-in" data-user="SECRET-user">
    <header>Hello SECRET-name</header>
    <nav>SECRET-nav</nav>
    <article><header><h1>Tart</h1></header>
      <!-- SECRET-comment -->
      <img src="https://food.test/tart.jpg" onerror="SECRET()" width="900">
      <img src="data:image/png;base64,SECRET">
      <aside class="recipe__ingredients"><ul><li>2 pears</li></ul></aside>
      <aside>SECRET-ad</aside>
      <a href="javascript:SECRET()">tip</a>
      <p style="display:none" data-x="SECRET">hidden</p>
    </article>
    ${LD}
    <form><input type="hidden" value="SECRET-form">SECRET-newsletter</form>
    <div id="comments">SECRET-reader</div>
    <iframe srcdoc="SECRET"></iframe>
    <footer>SECRET-foot</footer></body></html>`;

  it("keeps the recipe and drops what is the person's or the site's", () => {
    const kept = trimPage(PAGE)!;
    expect(kept).not.toMatch(/SECRET/);
    for (const words of [
      "<title>Tart</title>",
      LD,
      "og:image",
      'rel="canonical"',
      "<h1>Tart</h1>",
      "2 pears",
      'src="https://food.test/tart.jpg"',
    ]) {
      expect(kept).toContain(words);
    }
  });

  it("unwraps a form around the whole page", () => {
    const kept = trimPage(
      `<body><form action="/x"><input value="SECRET"><div class="recipe">2 pears</div></form></body>`,
    )!;
    expect(kept).toContain("2 pears");
    expect(kept).not.toMatch(/<form|SECRET/);
  });

  it("sends the recipe data alone when the page is too long, or nothing", () => {
    const long = PAGE.replace("2 pears", "pear ".repeat(1_000));
    const kept = trimPage(long, 2_000)!;
    expect(kept).toContain(LD);
    expect(kept).not.toContain("pear pear");
    expect(trimPage(`<p>${"pear ".repeat(1_000)}</p>`, 2_000)).toBeUndefined();
  });
});

describe("clipAddress", () => {
  it.each([
    [
      "https://food.test/tart?utm_source=x&unlocked_article_code=abc#step-2",
      undefined,
      "https://food.test/tart",
    ],
    [
      "https://food.test/tart?mkt_tok=a&ck_subscriber_id=b&pwd=c&id=7",
      undefined,
      "https://food.test/tart?id=7",
    ],
    [
      "https://m.food.com/tart?x=1",
      "https://www.food.com/pear-tart",
      "https://www.food.com/pear-tart",
    ],
    [
      "https://one.blogspot.com/tart",
      "https://two.blogspot.com/tart",
      "https://one.blogspot.com/tart",
    ],
    ["https://me:pw@food.test/tart", undefined, "https://food.test/tart"],
    [
      "https://www.food.test/tart?token=abc",
      "https://food.test/pear-tart",
      "https://food.test/pear-tart",
    ],
    /* A page's id in the query stays. */
    [
      "https://food.test/?p=123&email=a%40b.c",
      undefined,
      "https://food.test/?p=123",
    ],
    /* Another site's canonical, and a front page's, are not this page's. */
    [
      "https://food.test/tart",
      "https://evil.test/tart",
      "https://food.test/tart",
    ],
    ["https://food.test/tart", "https://food.test/", "https://food.test/tart"],
    ["https://food.test/tart", "javascript:x", "https://food.test/tart"],
    ["file:///etc/passwd", undefined, undefined],
    ["not a url", undefined, undefined],
  ])("%s (canonical %s) → %s", (raw, canonical, kept) => {
    expect(clipAddress(raw, canonical)).toBe(kept);
  });
});
