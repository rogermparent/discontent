/**
 * A case study's clips. A picture line whose file is a video is one:
 * `![What it shows](/uploads/project/<slug>/uploads/import.mp4)`. Its still is
 * the picture of the same name beside it, `import.jpg`. A pair made for the dark
 * theme goes beside those as `import-dark.mp4` and `import-dark.jpg`.
 */
const CLIP = /\.(mp4|webm)$/i;

export const isClip = (src: string) => CLIP.test(src);

export const stillOf = (src: string) => src.replace(CLIP, ".jpg");

export const darkOf = (src: string) => src.replace(CLIP, "-dark$&");

/** The site's own uploads: what else a page links is not ours to look for. */
export const isUpload = (src: string) => src.startsWith("/uploads/");

/** Every uploaded clip a text shows, as it writes them. */
export function clipsIn(content: string): string[] {
  return [...content.matchAll(/!\[[^\]]*\]\(([^\s)]+)/g)]
    .map(([, src]) => src)
    .filter((src) => isUpload(src) && isClip(src));
}

/** The files that are there, by address. A still says its shape. */
export type ClipFiles = Record<string, { width?: number; height?: number }>;
