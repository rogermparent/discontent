// @vitest-environment node
//
// The roundup parser (epic 34, D11) against saved pages: two of Sally's
// (fetched once each, 2026-10-13, and trimmed — `test/fixtures/roundups/`),
// one hand-written cross-site roundup, and a page that is no roundup at all;
// and (62l) Sally's Cookie Palooza category page (fetched once, 2026-12-07,
// trimmed) with hand-written archive pages. Nothing here touches the network.

import { readFile } from "fs/promises";
import { join } from "path";
import { describe, expect, it } from "vitest";

import {
  MIN_ARCHIVE_CARDS,
  canonicalItemUrl,
  isPrivateHost,
  nameFromUrl,
  pageNumberOf,
  parseRoundupPage,
  paceKey,
  siteKey,
  sourceUrlKey,
} from "../websites/recipe-website/common/util/roundupPage";
import {
  isYouTubeHost,
  youTubeSourceKey,
  youTubeVideoId,
} from "../websites/recipe-website/common/util/videoUrl";

const FIXTURES = join(__dirname, "fixtures/roundups");

async function parseFixture(file: string, url: string) {
  return parseRoundupPage(await readFile(join(FIXTURES, file), "utf8"), url);
}

const SALLY = "https://sallysbakingaddiction.com";

describe("URL helpers", () => {
  it("canonicalizes an item URL: no query, fragment or comment page", () => {
    expect(
      canonicalItemUrl(
        "/apple-pie-recipe/comment-page-3/?utm_source=x#comments",
        `${SALLY}/thanksgiving-pie-recipes/`,
      ),
    ).toBe(`${SALLY}/apple-pie-recipe/`);
    expect(canonicalItemUrl("mailto:me@example.com", SALLY)).toBeUndefined();
    expect(canonicalItemUrl("javascript:void(0)", SALLY)).toBeUndefined();
  });

  it("keys a source URL without www, scheme, trailing slash or query", () => {
    const key = sourceUrlKey(`${SALLY}/apple-pie-recipe/`);
    expect(key).toBe("sallysbakingaddiction.com/apple-pie-recipe");
    for (const variant of [
      "http://www.sallysbakingaddiction.com/apple-pie-recipe",
      "https://WWW.SallysBakingAddiction.com/apple-pie-recipe/?print=1",
      `${SALLY}/apple-pie-recipe/#comments`,
    ]) {
      expect(sourceUrlKey(variant), variant).toBe(key);
    }
  });

  it("keys every spelling of one YouTube video alike, and two videos apart (46b)", () => {
    const key = "youtube.com/watch/dQw4w9WgXcQ";
    for (const variant of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
      "http://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ",
      "https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RD",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ?si=abc&t=10",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "https://youtube.com/shorts/dQw4w9WgXcQ/",
      "https://www.youtube.com/embed/dQw4w9WgXcQ?start=5",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
      "https://www.youtube.com/live/dQw4w9WgXcQ",
      "https://WWW.YouTube.com/watch?v=dQw4w9WgXcQ#comments",
    ]) {
      expect(sourceUrlKey(variant), variant).toBe(key);
      expect(youTubeVideoId(variant), variant).toBe("dQw4w9WgXcQ");
    }
    /* The old collision, both ways: two videos were one key,
     * `youtube.com/watch`, so each read as a duplicate of the other. */
    const a = sourceUrlKey("https://www.youtube.com/watch?v=AAAAAAAAAAA");
    const b = sourceUrlKey("https://www.youtube.com/watch?v=BBBBBBBBBBB");
    expect(a).toBe("youtube.com/watch/AAAAAAAAAAA");
    expect(b).toBe("youtube.com/watch/BBBBBBBBBBB");
    expect(a).not.toBe(b);
    expect(sourceUrlKey("https://youtu.be/BBBBBBBBBBB")).toBe(b);
    expect(sourceUrlKey("https://youtu.be/AAAAAAAAAAA")).not.toBe(b);
  });

  it("keys a YouTube page that names no video by its path, as before", () => {
    expect(youTubeVideoId("https://www.youtube.com/@SallysBaking")).toBe(
      undefined,
    );
    expect(sourceUrlKey("https://www.youtube.com/@SallysBaking/")).toBe(
      "youtube.com/@SallysBaking",
    );
    expect(sourceUrlKey("https://www.youtube.com/watch")).toBe(
      "youtube.com/watch",
    );
    expect(sourceUrlKey("https://www.youtube.com/playlist?list=PL1")).toBe(
      "youtube.com/playlist",
    );
    /* Not YouTube: a look-alike host keeps the old key. */
    expect(youTubeSourceKey("https://notyoutube.com/watch?v=dQw4w9WgXcQ")).toBe(
      undefined,
    );
    expect(sourceUrlKey("https://notyoutube.com/watch?v=dQw4w9WgXcQ")).toBe(
      "notyoutube.com/watch",
    );
    expect(isYouTubeHost("m.youtube.com")).toBe(true);
    expect(isYouTubeHost("youtu.be")).toBe(true);
    expect(isYouTubeHost("vimeo.com")).toBe(false);
  });

  it("paces a CDN with its site, and keeps two local ports apart", () => {
    expect(siteKey("https://cdn.example.com/a.jpg")).toBe("example.com");
    expect(siteKey("https://www.example.com/a/")).toBe("example.com");
    expect(siteKey("http://127.0.0.1:4001/a")).toBe("127.0.0.1:4001");
    expect(siteKey("http://127.0.0.1:4002/a")).toBe("127.0.0.1:4002");
    expect(siteKey("http://localhost:3019/a")).toBe("localhost:3019");
  });

  it("reads a .co.uk site's registrable domain, not `co.uk` (39e De1)", () => {
    expect(siteKey("https://www.bbcgoodfood.co.uk/r/")).toBe(
      "bbcgoodfood.co.uk",
    );
    expect(siteKey("https://a.example.co.uk/r/")).toBe("example.co.uk");
    expect(siteKey("https://other.co.uk/r/")).toBe("other.co.uk");
    /* The parsers' site is the ICANN one: a CDN is still one site there. */
    expect(siteKey("https://d1abc.cloudfront.net/x.jpg")).toBe(
      "cloudfront.net",
    );
    expect(siteKey("not a url")).toBeUndefined();
  });

  it("paces and drops by registrable domain (39e De1, after 38-Db6)", () => {
    const same = (a: string, b: string) =>
      expect(paceKey(a), `${a} ≡ ${b}`).toBe(paceKey(b));
    const apart = (a: string, b: string) =>
      expect(paceKey(a), `${a} ≢ ${b}`).not.toBe(paceKey(b));

    /* One site's hosts are one line. */
    same("https://a.example.co.uk/r/", "https://b.example.co.uk/s/");
    same("https://a.example.co.uk/r/", "https://example.co.uk/");
    same("https://www.x.com/r/", "https://x.com/");
    same("https://cdn.x.com/a.jpg", "https://www.x.com/r/");
    expect(paceKey("https://WWW.Example.com/a/")).toBe("example.com");
    expect(paceKey("https://cdn.example.com/a.jpg")).toBe("example.com");
    expect(paceKey("https://img.food.example.com./a.jpg")).toBe("example.com");
    expect(paceKey("https://www.bbcgoodfood.co.uk/r/")).toBe(
      "bbcgoodfood.co.uk",
    );

    /* Two sites under one public suffix are two lines. */
    apart("https://example.co.uk/", "https://other.co.uk/");
    apart(
      "https://www.bbcgoodfood.co.uk/r/",
      "https://www.deliciousmagazine.co.uk/r/",
    );
    apart("https://example.com/", "https://example.org/");

    /* A shared host's tenants are their own: the list's private section… */
    expect(paceKey("https://d1abc.cloudfront.net/x.jpg")).toBe(
      "d1abc.cloudfront.net",
    );
    apart(
      "https://d1abc.cloudfront.net/x.jpg",
      "https://d2def.cloudfront.net/y.jpg",
    );
    apart("https://me.github.io/r/", "https://you.github.io/r/");
    apart("https://me.blogspot.com/r/", "https://you.blogspot.com/r/");
    /* …and the shared hosts it doesn't know (`SHARED_HOSTS`). */
    expect(paceKey("https://i0.wp.com/example.com/a.jpg")).toBe("i0.wp.com");
    expect(paceKey("https://i1.wp.com/other.org/b.jpg")).toBe("i1.wp.com");
    apart("https://me.wordpress.com/r/", "https://you.wordpress.com/r/");
    expect(paceKey("https://www.me.wordpress.com/r/")).toBe("me.wordpress.com");

    /* A host that is itself a public suffix, or `www.` plus one. */
    expect(paceKey("https://co.uk/")).toBe("co.uk");
    expect(paceKey("https://www.com/")).toBe("www.com");

    /* IP literals and single labels keep their port: two fixtures, two lines. */
    expect(paceKey("http://127.0.0.1:4001/a")).toBe("127.0.0.1:4001");
    apart("http://127.0.0.1:4001/a", "http://127.0.0.1:4002/a");
    expect(paceKey("http://[::1]:4001/a")).toBe("[::1]:4001");
    expect(paceKey("http://localhost:3019/a")).toBe("localhost:3019");
    expect(paceKey("not a url")).toBeUndefined();
  });

  it("names a page from its URL when nothing else does", () => {
    expect(nameFromUrl(`${SALLY}/the-great-pumpkin-pie-recipe/`)).toBe(
      "The Great Pumpkin Pie Recipe",
    );
  });
});

describe("parseRoundupPage", () => {
  it("reads an ItemList roundup in its order, named and pictured from the body", async () => {
    const parsed = await parseFixture(
      "sally-thanksgiving-pies.html",
      `${SALLY}/thanksgiving-pie-recipes/`,
    );
    expect(parsed).toMatchObject({
      title: "40+ Thanksgiving Pie Recipes",
      canonical: `${SALLY}/thanksgiving-pie-recipes/`,
      source: "itemlist",
    });
    expect(parsed.reason).toBeUndefined();
    expect(parsed.items).toHaveLength(40);
    /* Sally's ItemList carries URLs only: the card headings name them. */
    expect(parsed.items[0]).toEqual({
      url: `${SALLY}/the-great-pumpkin-pie-recipe/`,
      name: "The Great Pumpkin Pie Recipe",
      image: `${SALLY}/wp-content/uploads/2014/10/great-pumpkin-pie-2.jpg`,
    });
    expect(parsed.items[7]).toMatchObject({
      url: `${SALLY}/salted-caramel-apple-pie-bars/`,
      name: "Salted Caramel Apple Pie Bars",
    });
    /* The BreadcrumbList is an ItemList's cousin, not a list of recipes. */
    expect(parsed.items.map((item) => item.url)).not.toContain(
      `${SALLY}/recipe-index/`,
    );
    /* Every item is unique, and none is the cookbook a card links in passing. */
    const urls = parsed.items.map((item) => item.url);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls).not.toContain(`${SALLY}/sallys-baking-101/`);
    for (const item of parsed.items) {
      expect(item.name, item.url).not.toMatch(/view the recipe/i);
      expect(item.image, item.url).toMatch(/^https:\/\//);
    }
  });

  it("reads a links-only roundup from its cards, in card order, dropping the rest", async () => {
    const parsed = await parseFixture(
      "sally-halloween-links.html",
      `${SALLY}/easy-halloween-recipes/`,
    );
    expect(parsed).toMatchObject({
      title: "Easy Halloween Dessert Recipes",
      source: "links",
      hasRecipe: false,
    });
    const urls = parsed.items.map((item) => item.url);
    /* The 14 cards, in their order — not the order the intro mentions them. */
    expect(urls).toHaveLength(14);
    expect(urls.slice(0, 3)).toEqual([
      `${SALLY}/halloween-chocolate-cookies/`,
      `${SALLY}/reeses-peanut-butter-white-chocolate-bark/`,
      `${SALLY}/halloween-cupcakes/`,
    ]);
    expect(parsed.items[4]).toMatchObject({
      url: `${SALLY}/homemade-caramel-apples/`,
      name: "Homemade Caramel Apples",
      image: `${SALLY}/wp-content/uploads/2019/09/homemade-caramel-apples-with-sprinkles.jpg`,
    });
    /* Not the menu, breadcrumbs, the "More Fall Recipes" callout, the
     * disclosure, Amazon, print, share, related posts, comments or footer. */
    for (const dropped of [
      `${SALLY}/recipe-index/`,
      `${SALLY}/category/halloween`,
      `${SALLY}/fall-cake-ideas/`,
      `${SALLY}/pumpkin-dessert-recipes/`,
      `${SALLY}/disclosure-policy/`,
      "https://amzn.to/475W8WW",
      `${SALLY}/easy-halloween-recipes/print/77721/`,
      `${SALLY}/homemade-cheddar-biscuits/`,
      `${SALLY}/about/`,
    ]) {
      expect(urls, dropped).not.toContain(dropped);
    }
    expect(urls.some((url) => /pinterest|facebook/.test(url))).toBe(false);
  });

  it("reads a cross-site roundup: headings name picture links, same site first", async () => {
    const parsed = await parseFixture(
      "cross-site-cookies.html",
      "https://www.example.org/best-christmas-cookies/",
    );
    expect(parsed).toMatchObject({
      title: "The Best Christmas Cookies From Around the Web",
      source: "links",
    });
    expect(parsed.items).toEqual([
      {
        url: "https://www.example.org/brown-butter-shortbread/",
        name: "Brown Butter Shortbread",
        image: "https://www.example.org/uploads/shortbread.jpg",
      },
      {
        /* Query and fragment gone; the lazy image, not the placeholder. */
        url: "https://bakes.example.com/gingerbread-cookies/",
        name: "Gingerbread Cookies",
        image:
          "https://bakes.example.com/wp-content/uploads/gingerbread-1200x1800.jpg",
      },
      {
        url: "https://www.example.net/recipes/linzer-cookies",
        name: "Linzer Cookies",
        image: "https://www.example.net/img/linzer-1200.jpg",
      },
      /* Spritz is `rel="sponsored"`, and the comments' sugar cookies are not
       * the article's. */
      {
        url: "https://bakes.example.com/chocolate-crinkle-cookies/",
        name: "Chocolate Crinkles",
        image: "https://bakes.example.com/crinkles.jpg",
      },
    ]);
  });

  it("finds no list on a page that is neither, and says why", async () => {
    const parsed = await parseFixture(
      "single-recipe.html",
      "https://kitchen.example.com/recipes/pecan-pie/",
    );
    expect(parsed.items).toEqual([]);
    expect(parsed.source).toBeUndefined();
    expect(parsed.hasRecipe).toBe(true);
    expect(parsed.reason).toMatch(/No schema\.org ItemList/);
    expect(parsed.reason).toMatch(/only 2 candidate links/);
    expect(parsed.reason).toMatch(/Recipe of its own/);
  });

  it("drops a public page's private links, resolves against the page, and dedupes spellings", () => {
    const card = (href: string, name: string) =>
      `<div><a href="${href}"><img src="/i/${name}.jpg"></a><h2>${name}</h2></div>`;
    const html = [
      `<html><head><link rel="canonical" href="https://mirror.example.net/elsewhere/list/"></head>`,
      "<body><article><div class='entry-content'>",
      card("/recipes/one/", "One"),
      card("https://www.example.com/recipes/one", "One again"),
      card("http://192.168.1.10/admin/", "Router"),
      card("http://169.254.169.254/latest/meta-data/", "Metadata"),
      card("http://localhost:3000/secret/", "Local"),
      card("http://[fd00::1]/inside/", "Ula"),
      card("recipes/two/", "Two"),
      card("https://example.com/recipes/three/", "Three"),
      "</div></article></body></html>",
    ].join("");

    const parsed = parseRoundupPage(html, "https://example.com/lists/best/");
    expect(parsed.items.map(({ url, name }) => ({ url, name }))).toEqual([
      /* `www.` and a missing slash are the same page: one item. */
      { url: "https://example.com/recipes/one/", name: "One" },
      /* Relative to the page, not to its canonical. */
      { url: "https://example.com/lists/best/recipes/two/", name: "Two" },
      { url: "https://example.com/recipes/three/", name: "Three" },
    ]);

    /* 46a: a page on a private network no longer lists its neighbours by
     * default — only when a test's fixture host allows it. */
    expect(
      parseRoundupPage(html, "http://192.168.1.5/list/").items.map(
        (item) => item.name,
      ),
    ).not.toEqual(expect.arrayContaining(["Router"]));
    const local = parseRoundupPage(html, "http://192.168.1.5/list/", {
      allowPrivateLinks: true,
    });
    expect(local.items.map((item) => item.name)).toEqual(
      expect.arrayContaining(["Router", "Metadata", "Local", "Ula"]),
    );
  });

  it("knows a private host", () => {
    for (const url of [
      "http://127.0.0.1/",
      "http://10.1.2.3/",
      "http://172.20.0.1/",
      "http://192.168.0.1/",
      "http://169.254.169.254/",
      "http://0.0.0.0/",
      "http://localhost:8080/",
      "http://[::1]/",
      "http://[fe80::1]/",
      "http://[fc00::2]/",
      "http://[::ffff:10.0.0.1]/",
    ]) {
      expect(isPrivateHost(url), url).toBe(true);
    }
    for (const url of [
      "https://sallysbakingaddiction.com/",
      "http://172.32.0.1/",
      "http://8.8.8.8/",
      "http://[2606:4700::1]/",
    ]) {
      expect(isPrivateHost(url), url).toBe(false);
    }
  });

  it("takes names and pictures from the ItemList itself when it has them", () => {
    const html = `<html><head><script type="application/ld+json">${JSON.stringify(
      {
        "@context": "https://schema.org",
        "@type": "ItemList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 2,
            item: {
              "@id": "https://b.example.com/two/",
              name: "Two",
              image: { url: "https://b.example.com/two.jpg" },
            },
          },
          {
            "@type": "ListItem",
            position: 1,
            url: "https://a.example.com/one/?ref=list",
            name: "1. One",
          },
          /* The page itself and a duplicate are dropped. */
          {
            "@type": "ListItem",
            position: 3,
            url: "https://x.example.com/list/",
          },
          {
            "@type": "ListItem",
            position: 4,
            url: "https://a.example.com/one",
          },
        ],
      },
    )}</script></head><body></body></html>`;
    const parsed = parseRoundupPage(html, "https://x.example.com/list/");
    expect(parsed.source).toBe("itemlist");
    expect(parsed.items).toEqual([
      { url: "https://a.example.com/one/", name: "One" },
      {
        url: "https://b.example.com/two/",
        name: "Two",
        image: "https://b.example.com/two.jpg",
      },
    ]);
  });
});

describe("category and archive pages (62l)", () => {
  const PALOOZA = `${SALLY}/category/sallys-cookie-palooza/`;
  const CANONICAL = `${SALLY}/category/sallys-baking-traditions/sallys-cookie-palooza/`;
  const FIXTURE = "sally-cookie-palooza-category.html";

  /* The cards, in page order, each once: Start Here (3), the gingerbread
   * house callout, the 2026 block (3), the 2013 block (2), the tips block
   * (1), then the latest posts not already listed (3 of 5). */
  const CARDS = [
    "christmas-sugar-cookies",
    "double-chocolate-crinkle-cookies",
    "soft-thick-snickerdoodles-in-20-minutes",
    "gingerbread-house",
    "pistachio-cardamom-cut-out-cookies",
    "scotcheroo-cookies",
    "cream-cheese-sprinkle-crinkles",
    "chocolate-turtle-cookies",
    "raspberry-almond-thumbprint-cookies",
    "baking-basics-how-to-freeze-cookie-dough",
    "cranberry-bliss-shortbread",
    "speculoos-cookies",
    "peppermint-brownie-bark",
  ].map((slug) => `${SALLY}/${slug}/`);

  const withJsonLd = (html: string, node: unknown) =>
    html.replace(
      "</head>",
      `<script type="application/ld+json">${JSON.stringify(node)}</script></head>`,
    );

  it("reads Sally's category page from its post cards, though its SEO data names no list", async () => {
    const parsed = await parseFixture(FIXTURE, PALOOZA);
    expect(parsed).toMatchObject({
      /* `og:title` less the site's name. */
      title: "Sally's Cookie Palooza",
      canonical: CANONICAL,
      source: "archive",
      hasRecipe: false,
    });
    expect(parsed.reason).toBeUndefined();
    expect(parsed.items.map((item) => item.url)).toEqual(CARDS);
    /* Card titles name the items; the lazy picture, not the placeholder. */
    expect(parsed.items[0]).toEqual({
      url: `${SALLY}/christmas-sugar-cookies/`,
      name: "Christmas Sugar Cookies Recipe with Easy Icing",
      image: `${SALLY}/wp-content/uploads/2014/12/decorated-christmas-sugar-cookies-with-icing-600x900.jpg`,
    });
    expect(parsed.items[10]).toEqual({
      url: `${SALLY}/cranberry-bliss-shortbread/`,
      name: "Cranberry Bliss Shortbread",
      image: `${SALLY}/wp-content/uploads/2026/11/cranberry-bliss-shortbread-600x900.jpg`,
    });
    expect(parsed.items[3].name).toBe("Homemade Gingerbread House");
    for (const item of parsed.items) {
      expect(item.name, item.url).not.toMatch(/comment|view|get the recipe/i);
      expect(item.image, item.url).toMatch(
        /^https:\/\/sallysbakingaddiction\.com\//,
      );
    }
  });

  it("leaves out the page's chrome, archives, pagination, products and prose links", async () => {
    const urls = (await parseFixture(FIXTURE, PALOOZA)).items.map(
      (item) => item.url,
    );
    for (const dropped of [
      /* The header's cookbook banner and menu, the drawer, the footer. */
      `${SALLY}/sallys-baking-101/`,
      `${SALLY}/recipe-index/`,
      `${SALLY}/baking-tools/`,
      `${SALLY}/about/`,
      /* "Sally's Classics" above the footer, on every page of the site. */
      `${SALLY}/best-sugar-cookies/`,
      /* The description's prose links: mentions, not cards. */
      `${SALLY}/marshmallow-surprise-hot-cocoa-cookies/`,
      `${SALLY}/spritz-cookies/`,
      /* A "View More Tools" button beside two Amazon products. */
      `${SALLY}/10-best-cookie-baking-tools/`,
    ]) {
      expect(urls, dropped).not.toContain(dropped);
    }
    for (const url of urls) {
      expect(url).not.toMatch(/\/(category|page)\/|amzn|amazon|%22/);
    }
  });

  it("says the list goes on: page 1 of 4, and the next page", async () => {
    const parsed = await parseFixture(FIXTURE, PALOOZA);
    expect(parsed.pages).toEqual({
      page: 1,
      last: 4,
      /* `<link rel="next">`, the canonical's spelling. */
      next: `${CANONICAL}page/2/`,
    });
    /* Read as page 2, the next is page 3 (from the pagination's links). */
    const second = await parseFixture(FIXTURE, `${PALOOZA}page/2/`);
    expect(second.source).toBe("archive");
    expect(second.pages).toEqual({
      page: 2,
      last: 4,
      next: `${PALOOZA}page/3/`,
    });
  });

  it("ignores an ItemList of one, or a Recipe, on a page that says it is an archive", async () => {
    const html = await readFile(join(FIXTURES, FIXTURE), "utf8");
    const one = parseRoundupPage(
      withJsonLd(html, {
        "@context": "https://schema.org",
        "@type": "ItemList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            url: `${SALLY}/speculoos-cookies/`,
          },
        ],
      }),
      PALOOZA,
    );
    expect(one.source).toBe("archive");
    expect(one.items.map((item) => item.url)).toEqual(CARDS);

    const recipe = parseRoundupPage(
      withJsonLd(html, {
        "@context": "https://schema.org",
        "@type": "Recipe",
        name: "Cranberry Bliss Shortbread",
      }),
      PALOOZA,
    );
    /* The page's `CollectionPage` and `archive` body class say so. */
    expect(recipe).toMatchObject({ source: "archive", hasRecipe: true });
    expect(recipe.items).toHaveLength(CARDS.length);
  });

  it("reads a Recipe page as one recipe when only its path says list (62l review)", async () => {
    /* The fixture less its strong signs: a `WebPage`, no archive body class. */
    const html = (await readFile(join(FIXTURES, FIXTURE), "utf8"))
      .replace('"@type":"CollectionPage"', '"@type":"WebPage"')
      .replace('<body class="archive ', '<body class="');
    /* With no Recipe, the `/category/` path is still enough. */
    expect(parseRoundupPage(html, PALOOZA).source).toBe("archive");

    const recipe = parseRoundupPage(
      withJsonLd(html, {
        "@context": "https://schema.org",
        "@type": "Recipe",
        name: "Cranberry Bliss Shortbread",
      }),
      PALOOZA,
    );
    expect(recipe.items).toEqual([]);
    expect(recipe.reason).toMatch(/Recipe of its own/);
  });

  it("keeps an ItemList of one on a page that is no list, as before", async () => {
    const html = await readFile(join(FIXTURES, "single-recipe.html"), "utf8");
    const parsed = parseRoundupPage(
      withJsonLd(html, {
        "@context": "https://schema.org",
        "@type": "ItemList",
        itemListElement: [{ "@type": "ListItem", position: 1, url: "/tart/" }],
      }),
      "https://kitchen.example.com/recipes/pecan-pie/",
    );
    expect(parsed.source).toBe("itemlist");
    expect(parsed.items.map((item) => item.url)).toEqual([
      "https://kitchen.example.com/tart/",
    ]);
  });

  it("reads a WordPress archive: entry headers kept, sidebar, footers and other sites dropped", () => {
    const site = "https://kitchen.example.com";
    const post = (slug: string, name: string) =>
      `<article class="post type-post hentry category-soups">` +
      `<header class="entry-header"><h2 class="entry-title"><a href="${site}/${slug}/" rel="bookmark">${name}</a></h2></header>` +
      `<div class="entry-content"><p>Good with <a href="https://other.example.net/croutons/">croutons</a>.</p>` +
      `<a class="more-link" href="${site}/${slug}/#more-1">Continue reading</a></div>` +
      `<footer class="entry-footer"><a href="${site}/category/soups/">Soups</a> <a href="${site}/${slug}/#respond">Leave a comment</a></footer>` +
      `</article>`;
    const html = [
      `<html><head><title>Soups Archives - Example Kitchen</title><meta property="og:site_name" content="Example Kitchen"></head>`,
      `<body class="archive category category-soups">`,
      `<header id="masthead" class="site-header"><a href="/">Example Kitchen</a><div class="menu"><a href="/best-chili/">Best Chili</a></div></header>`,
      `<div id="content" class="site-content"><main id="main" class="site-main">`,
      `<header class="page-header"><h1 class="page-title">Category: Soups</h1><div class="archive-description"><p>Warm bowls, like <a href="/tomato-soup/">my tomato soup</a>.</p></div></header>`,
      post("tomato-soup", "Tomato Soup"),
      post("split-pea-soup", "Split Pea Soup"),
      post("chicken-noodle-soup", "Chicken Noodle Soup"),
      /* A card with no heading: its one link is its entry. */
      `<article class="post"><p><a href="/minestrone/">Minestrone</a></p><p>A hearty one.</p></article>`,
      /* Another site's post is not this archive's. */
      `<article class="post"><h2><a href="https://other.example.net/pho/">Pho</a></h2></article>`,
      `<nav class="navigation pagination"><div class="nav-links"><span aria-current="page" class="page-numbers current">1</span>`,
      `<a class="page-numbers" href="/category/soups/page/2/">2</a><span class="page-numbers dots">…</span>`,
      `<a class="page-numbers" href="/category/soups/page/7/">7</a><a class="next page-numbers" href="/category/soups/page/2/">Next</a></div></nav>`,
      `</main><aside id="secondary" class="widget-area"><section class="widget"><ul><li><a href="/beef-stew/">Beef Stew</a></li></ul></section></aside></div>`,
      `<footer id="colophon" class="site-footer"><article class="post"><h3><a href="/footer-pick/">Footer Pick</a></h3></article></footer>`,
      `</body></html>`,
    ].join("");

    const parsed = parseRoundupPage(html, `${site}/category/soups/`);
    expect(parsed).toMatchObject({
      title: "Category: Soups",
      source: "archive",
    });
    expect(parsed.items).toEqual([
      { url: `${site}/tomato-soup/`, name: "Tomato Soup" },
      { url: `${site}/split-pea-soup/`, name: "Split Pea Soup" },
      { url: `${site}/chicken-noodle-soup/`, name: "Chicken Noodle Soup" },
      { url: `${site}/minestrone/`, name: "Minestrone" },
    ]);
    expect(parsed.pages).toEqual({
      page: 1,
      last: 7,
      next: `${site}/category/soups/page/2/`,
    });
  });

  const cards = (count: number) =>
    Array.from(
      { length: count },
      (_, index) =>
        `<article class="post"><a href="/cookie-${index + 1}/"><img src="/img/cookie-${index + 1}.jpg"></a><h2><a href="/cookie-${index + 1}/">Cookie ${index + 1}</a></h2></article>`,
    ).join("");

  it("reads many same-site cards as a list even with no archive sign, and a few as none", () => {
    const page = (count: number) =>
      `<html><head><title>Holiday Baking</title></head><body><main>${cards(count)}</main></body></html>`;
    const url = "https://kitchen.example.com/holiday-baking/";

    const many = parseRoundupPage(page(MIN_ARCHIVE_CARDS), url);
    expect(many.source).toBe("archive");
    expect(many.items.map((item) => item.name)).toEqual(
      Array.from({ length: MIN_ARCHIVE_CARDS }, (_, i) => `Cookie ${i + 1}`),
    );
    expect(many.pages).toBeUndefined();

    const few = parseRoundupPage(page(MIN_ARCHIVE_CARDS - 1), url);
    expect(few.items).toEqual([]);
    expect(few.reason).toBe(
      "No schema.org ItemList and only 1 candidate link in the article body — this does not look like a roundup.",
    );
  });

  const recipePage = (cardCount: number, bodyClass = "single single-post") =>
    `<html><head><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Recipe",
      name: "Pecan Pie",
    })}</script></head><body class="${bodyClass}"><article class="post hentry"><div class="entry-content"><p>Bake it.</p></div></article>` +
    `<section class="more-from-us">${cards(cardCount)}</section></body></html>`;

  it("reads a Recipe page at a list-like URL as one recipe (62l review)", () => {
    for (const url of [
      /* WordPress numeric permalinks, a series, a comment page's number. */
      "https://kitchen.example.com/archives/123",
      "https://kitchen.example.com/series/holiday/cake/",
      "https://kitchen.example.com/cake/?page=2",
    ]) {
      const parsed = parseRoundupPage(recipePage(4), url);
      expect(parsed.items, url).toEqual([]);
      expect(parsed.source, url).toBeUndefined();
      expect(parsed.reason, url).toMatch(/Recipe of its own/);
    }
    /* WordPress's archive body class is the theme's own word: the cards. */
    const archive = parseRoundupPage(
      recipePage(4, "archive category"),
      "https://kitchen.example.com/category/pies/",
    );
    expect(archive.source).toBe("archive");
    expect(archive.items).toHaveLength(4);
  });

  it("never reads a recipe page with broken JSON-LD and a recipe plugin's card as a list (62l review)", () => {
    const page = (card: string) =>
      `<html><head><script type="application/ld+json">{"@type": "Recipe", "name": "Pecan Pie",</script></head>` +
      `<body><article class="post hentry"><div class="entry-content"><p>Bake it.</p>${card}</div>` +
      `<section class="more-from-us">${cards(8)}</section></article></body></html>`;
    const url = "https://kitchen.example.com/pecan-pie/";
    for (const card of [
      `<div id="wprm-recipe-container-12" class="wprm-recipe-container"><div class="wprm-recipe wprm-recipe-template-x"><ul class="wprm-recipe-ingredients"><li>1 cup pecans</li></ul></div></div>`,
      `<div class="tasty-recipes"><ul><li>1 cup pecans</li></ul></div>`,
      `<div class="mv-create-card"><ul><li>1 cup pecans</li></ul></div>`,
      `<div class="recipe-card"><ul class="recipe-ingredients"><li>1 cup pecans</li></ul></div>`,
    ]) {
      const parsed = parseRoundupPage(page(card), url);
      expect(parsed.hasRecipe, card).toBe(false);
      expect(parsed.items, card).toEqual([]);
      expect(parsed.source, card).toBeUndefined();
    }
    /* Without the plugin's card, eight cards are a list, as before. */
    expect(parseRoundupPage(page(""), url).source).toBe("archive");
  });

  it("keeps a roundup's own list over the cards around it on a list path (62l review)", () => {
    const site = "https://kitchen.example.com";
    const roundup = `<div class="entry-content">${Array.from(
      { length: 10 },
      (_, i) =>
        `<h2>${i + 1}. <a href="${site}/roundup-cookie-${i + 1}/">Roundup Cookie ${i + 1}</a></h2><p>Chewy.</p>`,
    ).join("")}</div>`;
    const html = `<html><head><title>10 Cookies</title></head><body class="post-template-default single single-post"><article class="post hentry">${roundup}</article><section class="more-posts">${cards(12)}</section></body></html>`;
    const parsed = parseRoundupPage(html, `${site}/collection/10-cookies/`);
    expect(parsed.source).toBe("links");
    expect(parsed.items.map((item) => item.name)).toEqual(
      Array.from({ length: 10 }, (_, i) => `Roundup Cookie ${i + 1}`),
    );
  });

  it("keeps a category page's cross-site body list over its few same-site cards (62l review, Dl3)", () => {
    const site = "https://kitchen.example.com";
    const body = `<div class="entry-content"><p>Our favourites from friends:</p><ul>${Array.from(
      { length: 10 },
      (_, i) =>
        `<li><a href="https://friend-${i + 1}.example.net/cookies/">Friend's cookies ${i + 1}</a></li>`,
    ).join("")}</ul></div>`;
    const page = (extraJsonLd = "") =>
      `<html><head><script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "CollectionPage" })}</script>${extraJsonLd}</head>` +
      `<body class="archive category"><main>${body}${cards(3)}</main></body></html>`;
    const url = `${site}/category/cookies/`;

    const parsed = parseRoundupPage(page(), url);
    expect(parsed.source).toBe("links");
    expect(parsed.items).toHaveLength(10);
    for (const item of parsed.items) {
      expect(item.url).toMatch(/^https:\/\/friend-\d+\.example\.net\//);
    }

    /* An ItemList of one no longer hands the page to its cards: it is read
     * as main reads it, ahead of the body. */
    const withOne = parseRoundupPage(
      page(
        `<script type="application/ld+json">${JSON.stringify({
          "@context": "https://schema.org",
          "@type": "ItemList",
          itemListElement: [
            { "@type": "ListItem", position: 1, url: `${site}/cookie-1/` },
          ],
        })}</script>`,
      ),
      url,
    );
    expect(withOne.source).toBe("itemlist");
    expect(withOne.items.map((item) => item.url)).toEqual([
      `${site}/cookie-1/`,
    ]);
  });

  it("matches chrome by whole class tokens, and a card's header by where it is (62l review)", () => {
    const site = "https://kitchen.example.com";
    const card = (kind: string, slug: string, name: string) =>
      `<div class="${kind}"><header class="card-header"><h3><a href="${site}/${slug}/">${name}</a></h3></header><p>Good.</p></div>`;
    const grid =
      card("recipe-card", "fig-tart", "Fig Tart") +
      card("post-item", "plum-cake", "Plum Cake") +
      card("grid-item", "pear-pie", "Pear Pie");
    const page = (open: string, close: string) =>
      `<html><head><title>Fruit</title></head><body class="archive category">` +
      `<div id="site-header"><a href="${site}/about/"><img src="/logo.png"></a><h2><a href="${site}/start-here/">Start Here</a></h2></div>` +
      /* A category description with no links: the body reader's root. */
      `${open}<div class="entry-content"><p>All our fruit.</p></div><div class="grid">${grid}</div>${close}` +
      `<div class="sidebar"><h3><a href="${site}/popular-bread/">Popular Bread</a></h3></div>` +
      `<div class="site-footer"><h3><a href="${site}/footer-pick/">Footer Pick</a></h3></div>` +
      `</body></html>`;
    const url = `${site}/category/fruit/`;
    for (const [open, close] of [
      [
        `<div class="off-canvas-wrapper"><div class="off-canvas-content">`,
        `</div></div>`,
      ],
      [`<div class="mdc-drawer-app-content">`, `</div>`],
      [`<div class="has-footer-reveal">`, `</div>`],
      /* Genesis: the posts' wrapper names its sidebar; the sidebar is apart. */
      [
        `<div class="content-sidebar-wrap"><main class="content">`,
        `</main></div>`,
      ],
      [`<div class="site-inner has-sidebar"><main>`, `</main></div>`],
    ]) {
      const parsed = parseRoundupPage(page(open, close), url);
      expect(parsed.source, open).toBe("archive");
      expect(parsed.items, open).toEqual([
        { url: `${site}/fig-tart/`, name: "Fig Tart" },
        { url: `${site}/plum-cake/`, name: "Plum Cake" },
        { url: `${site}/pear-pie/`, name: "Pear Pie" },
      ]);
    }
  });

  it("offers only the same list's next page (62l review)", () => {
    const site = "https://kitchen.example.com";
    const url = `${site}/category/pies/`;
    const page = (head: string, pagination = "") =>
      `<html><head>${head}</head><body class="archive"><main>${cards(4)}${pagination}</main></body></html>`;

    /* Another category's page 2 is not this list's. */
    const other = parseRoundupPage(
      page(`<link rel="next" href="${site}/category/cakes/page/2/">`),
      url,
    );
    expect(other.source).toBe("archive");
    expect(other.pages).toBeUndefined();

    /* The pagination's own page 2 is, past a wrong rel="next". */
    const own = parseRoundupPage(
      page(
        `<link rel="next" href="${site}/category/cakes/page/2/">`,
        `<div class="nav-links"><a class="page-numbers" href="${site}/category/cakes/page/9/">9</a><a class="page-numbers" href="${site}/category/pies/page/2/">2</a><a class="page-numbers" href="${site}/category/pies/page/3/">3</a></div>`,
      ),
      url,
    );
    expect(own.pages).toEqual({
      page: 1,
      last: 3,
      next: `${site}/category/pies/page/2/`,
    });
  });

  it("never reads a recipe page's row of cards as a list", () => {
    const html =
      `<html><head><script type="application/ld+json">${JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Recipe",
        name: "Pecan Pie",
      })}</script></head><body><article class="post"><div class="entry-content"><p>Bake it.</p></div></article>` +
      `<section class="more-from-us">${cards(8)}</section></body></html>`;
    const parsed = parseRoundupPage(
      html,
      "https://kitchen.example.com/pecan-pie/",
    );
    expect(parsed.items).toEqual([]);
    expect(parsed.reason).toMatch(/Recipe of its own/);
  });

  it("says why a list page with too few cards lists nothing", () => {
    const parsed = parseRoundupPage(
      `<html><body class="archive"><main>${cards(2)}</main></body></html>`,
      "https://kitchen.example.com/category/pies/",
    );
    expect(parsed.items).toEqual([]);
    expect(parsed.reason).toMatch(
      /^No schema\.org ItemList and .* in the article body, and only 2 post cards on this list page — this does not look like a roundup\.$/,
    );
  });

  it("reads a list page's number from its URL", () => {
    expect(pageNumberOf(`${PALOOZA}page/3/`)).toBe(3);
    expect(pageNumberOf(`${PALOOZA}page/3`)).toBe(3);
    expect(pageNumberOf("https://example.com/soups/?paged=4")).toBe(4);
    expect(pageNumberOf("https://example.com/soups/?page=2")).toBe(2);
    expect(pageNumberOf(PALOOZA)).toBe(1);
    expect(pageNumberOf("https://example.com/2023/page-turner-pie/")).toBe(1);
    expect(pageNumberOf("not a url")).toBe(1);
  });
});
