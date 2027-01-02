/*
 * The last step of `pnpm run build`: the same site in fewer files, since
 * Cloudflare Pages takes 20,000 (`docs/deploy-export.md`).
 *
 *   node scripts/finish-build.mjs [out]
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sizeLine, siteSize } from "@discontent/publish/siteSize.mjs";
import { sharePrefetch } from "./share-prefetch.mjs";
import { trimImages } from "./trim-images.mjs";

const out = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  process.argv[2] ?? process.env.EXPORT_OUT_DIR ?? "out",
);
const { kept, removed, originals } = trimImages(out);
console.log(
  `Photos: kept ${kept} files, left out ${removed} this site never asks for ` +
    `and ${originals} originals.`,
);
console.log(`Prefetch files: ${sharePrefetch(out)} fewer, by sharing.`);
console.log(sizeLine(siteSize(out)));
