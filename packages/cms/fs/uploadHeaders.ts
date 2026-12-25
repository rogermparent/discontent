/** The types an uploads route names; anything else is served without one. */
const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  pdf: "application/pdf",
};

/** A document of its own origin, with no scripts and nothing loaded. */
const DOCUMENT_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; sandbox";

/**
 * The headers an uploads route serves a file with: its type by extension,
 * `nosniff` so a browser never guesses another, and a sandbox for what could
 * be read as a document (an SVG, or a file with no type here). None of it
 * changes a picture shown on a page.
 */
export function uploadHeaders(filename: string): Record<string, string> {
  const type = TYPES[filename.split(".").pop()?.toLowerCase() ?? ""];
  return {
    ...(type ? { "content-type": type } : {}),
    "x-content-type-options": "nosniff",
    ...(!type || type === "image/svg+xml"
      ? { "content-security-policy": DOCUMENT_POLICY }
      : {}),
  };
}
