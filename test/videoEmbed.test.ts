// @vitest-environment node
//
// 52c: an import keeps a page's embed, never a raw video file. Roger
// (2026-11-29): "YouTube/online embeds are fine and encouraged but mp4
// hotlinks are bad for the source." The JSON-LD shapes are the ones the
// backlog's video note counted (41 raw links: jwplatform, Mediavine,
// Cloudinary, Food Network's playback API).

import { describe, expect, it } from "vitest";

import {
  importRecipeData,
  mapRecipePage,
} from "../websites/recipe-website/common/util/importRecipeData";
import { parseRecipePage } from "../websites/recipe-website/common/util/pageMetadata";
import type { CheckedFetch } from "../websites/recipe-website/common/util/politeFetch";
import { isEmbeddableVideoUrl } from "../websites/recipe-website/common/util/videoUrl";

const PAGE_URL = "https://recipes.example/carnitas/";

/** A page whose only JSON-LD block is `jsonLd`. */
function page(jsonLd: unknown): string {
  return `<!doctype html><html><head><title>Carnitas</title>
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head><body></body></html>`;
}

function recipe(video: unknown): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: "Slow Cooker Pork Carnitas",
    recipeIngredient: ["4 pounds pork shoulder"],
    recipeInstructions: [{ "@type": "HowToStep", text: "Cook it." }],
    ...(video === undefined ? {} : { video }),
  };
}

function videoOf(jsonLd: unknown): string | undefined {
  return mapRecipePage(PAGE_URL, parseRecipePage(page(jsonLd), PAGE_URL))
    ?.videoImportUrl;
}

function pageVideoOf(jsonLd: unknown): true | undefined {
  return mapRecipePage(PAGE_URL, parseRecipePage(page(jsonLd), PAGE_URL))
    ?.pageVideo;
}

const JW_MP4 = "https://content.jwplatform.com/videos/pQlHqmUe-K3AjnAEN.mp4";

describe("isEmbeddableVideoUrl", () => {
  it.each([
    "https://www.youtube.com/watch?v=8p-YMej-_Pg",
    "https://youtu.be/8p-YMej-_Pg",
    "https://www.youtube.com/embed/lfK15ESkoUU?feature=oembed",
    "https://www.youtube-nocookie.com/embed/lfK15ESkoUU",
    "https://www.youtube.com/shorts/lfK15ESkoUU",
    "https://m.youtube.com/watch?v=lfK15ESkoUU&t=32s",
    "https://vimeo.com/347119375",
    "https://player.vimeo.com/video/347119375?h=abc123",
    "https://vimeo.com/channels/staffpicks/347119375",
  ])("embeds %s", (url) => {
    expect(isEmbeddableVideoUrl(url)).toBe(true);
  });

  it.each([
    JW_MP4,
    "https://cdn.jwplayer.com/manifests/pQlHqmUe.m3u8",
    "https://content.jwplatform.com/players/pQlHqmUe-K3AjnAEN.html",
    "https://mediavine-res.cloudinary.com/video/upload/v1/abc/def.mp4",
    "https://res.cloudinary.com/demo/video/upload/dog.webm",
    "https://videos.mediavine.com/videos/abc123",
    "https://playback.foodnetwork.com/api/v1/video/12345",
    "https://player.vimeo.com/progressive_redirect/playback/347119375/rendition/720p/file.mp4?loc=external",
    "https://player.vimeo.com/external/347119375.hd.mp4?s=abc",
    /* A channel, not a video. */
    "https://www.youtube.com/@ChineseCookingDemystified",
    "https://vimeo.com/user12345",
    /* Lookalike hosts (46a). */
    "https://vimeo.com.attacker.example/347119375",
    "https://youtube.com.attacker.example/watch?v=lfK15ESkoUU",
    "javascript:alert(1)",
    "not a url",
  ])("does not embed %s", (url) => {
    expect(isEmbeddableVideoUrl(url)).toBe(false);
  });
});

describe("an import's video (getVideoUrl)", () => {
  it("prefers a YouTube embedUrl over a jwplatform mp4 contentUrl", () => {
    expect(
      videoOf(
        recipe({
          "@type": "VideoObject",
          name: "Carnitas",
          contentUrl: JW_MP4,
          embedUrl: "https://www.youtube.com/embed/lfK15ESkoUU",
        }),
      ),
    ).toBe("https://www.youtube.com/embed/lfK15ESkoUU");
  });

  it("stores nothing for a Mediavine or Cloudinary file and player", () => {
    expect(
      videoOf(
        recipe({
          "@type": "VideoObject",
          contentUrl:
            "https://mediavine-res.cloudinary.com/video/upload/v1/abc/def.mp4",
          embedUrl: "https://video.mediavine.com/videos/abc123.js",
        }),
      ),
    ).toBeUndefined();
    expect(
      videoOf(
        recipe({
          "@type": "VideoObject",
          contentUrl: JW_MP4,
          embedUrl: "https://content.jwplatform.com/players/pQlHqmUe.html",
        }),
      ),
    ).toBeUndefined();
    expect(
      videoOf(
        recipe({
          "@type": "VideoObject",
          contentUrl: "https://playback.foodnetwork.com/api/v1/video/12345",
        }),
      ),
    ).toBeUndefined();
    expect(videoOf(recipe(JW_MP4))).toBeUndefined();
  });

  it("says the page has a video it doesn't store (71b)", () => {
    expect(pageVideoOf(recipe(JW_MP4))).toBe(true);
    expect(
      pageVideoOf(
        recipe({
          "@type": "VideoObject",
          contentUrl: JW_MP4,
          embedUrl: "https://www.youtube.com/embed/lfK15ESkoUU",
        }),
      ),
    ).toBeUndefined();
    expect(pageVideoOf(recipe(undefined))).toBeUndefined();
  });

  it("takes a Vimeo url when the contentUrl is its file", () => {
    expect(
      videoOf(
        recipe({
          "@type": "VideoObject",
          contentUrl:
            "https://player.vimeo.com/progressive_redirect/playback/347119375/rendition/720p/file.mp4",
          url: "https://vimeo.com/347119375",
        }),
      ),
    ).toBe("https://vimeo.com/347119375");
  });

  it("keeps a YouTube contentUrl standing alone, as before", () => {
    expect(
      videoOf(
        recipe({
          "@type": "VideoObject",
          contentUrl: "https://www.youtube.com/watch?v=8p-YMej-_Pg",
        }),
      ),
    ).toBe("https://www.youtube.com/watch?v=8p-YMej-_Pg");
    expect(videoOf(recipe("https://youtu.be/8p-YMej-_Pg"))).toBe(
      "https://youtu.be/8p-YMej-_Pg",
    );
  });

  it("reads an array of VideoObjects in order, past the raw ones", () => {
    expect(
      videoOf(
        recipe([
          { "@type": "VideoObject", contentUrl: JW_MP4 },
          {
            "@type": "VideoObject",
            contentUrl: "https://www.youtube.com/watch?v=lfK15ESkoUU",
          },
          {
            "@type": "VideoObject",
            embedUrl: "https://player.vimeo.com/video/347119375",
          },
        ]),
      ),
    ).toBe("https://www.youtube.com/watch?v=lfK15ESkoUU");
    expect(
      videoOf(recipe([{ "@type": "VideoObject", contentUrl: JW_MP4 }])),
    ).toBeUndefined();
  });

  it("reads a Recipe inside a Yoast @graph", () => {
    const graph = {
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebPage", "@id": `${PAGE_URL}#webpage`, url: PAGE_URL },
        recipe({
          "@type": "VideoObject",
          contentUrl: JW_MP4,
          embedUrl: "//www.youtube-nocookie.com/embed/lfK15ESkoUU",
        }),
      ],
    };
    /* A protocol-relative embed resolves against the page. */
    expect(videoOf(graph)).toBe(
      "https://www.youtube-nocookie.com/embed/lfK15ESkoUU",
    );
    expect(
      videoOf({
        "@context": "https://schema.org",
        "@graph": [recipe({ "@type": "VideoObject", contentUrl: JW_MP4 })],
      }),
    ).toBeUndefined();
  });

  it("has no video when the page names none", () => {
    expect(videoOf(recipe(undefined))).toBeUndefined();
  });

  it("keeps a video page's own URL (the video-URL import path)", async () => {
    const fetcher = (() => {
      throw new Error("a video URL is not fetched here");
    }) as unknown as CheckedFetch;
    const imported = await importRecipeData(
      "https://www.dailymotion.com/video/x8abc12",
      { fetcher },
    );
    expect(imported?.videoImportUrl).toBe(
      "https://www.dailymotion.com/video/x8abc12",
    );
  });
});
