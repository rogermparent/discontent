import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const CLIPS = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const ROOT = resolve(CLIPS, "../..");
export const BLOG = resolve(CLIPS, "../blog");
export const EDITOR = resolve(ROOT, "websites/recipe-website/editor");
export const EXPORT = resolve(ROOT, "websites/recipe-website/export");
/** Sample content, server state and captures. Made afresh by each recording. */
export const WORK = resolve(CLIPS, ".work");
/** The finished clips and posters. */
export const OUT = resolve(CLIPS, "out");
