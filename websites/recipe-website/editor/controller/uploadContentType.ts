/**
 * The `Content-Type` an uploads route serves a file with, from its extension.
 *
 * The routes streamed files with no type at all, which browsers sniff past but
 * `fetchImageFile` (26a) rightly does not: an import from the editor's own
 * `/uploads/…` — which is what the Playwright fixtures serve their pages and
 * images from — would be refused as "not an image".
 */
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
  /*
   * Media only. An uploaded `.html` is deliberately left untyped: labelling it
   * `text/html` would make every upload a page that runs on the editor's
   * origin. The importer reads fixture pages server-side and never checks
   * their type.
   */
};

export function uploadContentType(filename: string): string | undefined {
  const extension = filename.split(".").pop()?.toLowerCase() ?? "";
  return TYPES[extension];
}

/** A document of its own origin, with no scripts and nothing loaded. */
export const UPLOAD_DOCUMENT_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; sandbox";

/**
 * Headers for `new NextResponse(stream, …)`: no type when it is unknown.
 *
 * A file opened at its own address is on the editor's origin, with the
 * owner's session. A photo or a video is only that, once `nosniff` stops a
 * browser guessing otherwise; an SVG is a document that can carry a script,
 * and so may a file with no type here be, so those are sandboxed too. None of
 * it changes a picture shown on a page.
 */
export function uploadHeaders(filename: string): HeadersInit {
  const type = uploadContentType(filename);
  return {
    ...(type ? { "content-type": type } : {}),
    "x-content-type-options": "nosniff",
    ...(!type || type === "image/svg+xml"
      ? { "content-security-policy": UPLOAD_DOCUMENT_POLICY }
      : {}),
  };
}
