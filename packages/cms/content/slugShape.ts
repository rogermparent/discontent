/*
 * Pure (no `fs`), so the former-slug fold and anything a client bundle
 * reaches can ask it too; `filesystem.ts` re-exports it.
 */

/**
 * The engine's slug shape: one non-empty path segment. No separator (`/`,
 * `\`), no `%` (a still-encoded param), no control character, and not `.` or
 * `..`. Every slug the engine makes (`@sindresorhus/slugify`) is far narrower;
 * this is only the floor that keeps a slug inside its directory.
 */
const SLUG_FORBIDDEN = /[/\\%\u0000-\u001f\u007f]/;

export function isContentSlug(slug: string): boolean {
  return (
    typeof slug === "string" &&
    slug !== "" &&
    slug !== "." &&
    slug !== ".." &&
    !SLUG_FORBIDDEN.test(slug)
  );
}
