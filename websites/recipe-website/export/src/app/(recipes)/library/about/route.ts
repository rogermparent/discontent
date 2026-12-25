import { gzipSync } from "node:zlib";
import { libraryAbout } from "recipe-website-common/controller/data/readLibrary";
import { deviceSizes, imageSizes } from "../../../../../imageSizes.mjs";
import { buildLibrary } from "../../../../library";

export const dynamic = "force-static";

/**
 * How new `/library/all` is, the photo widths this site has (72a), and about
 * how much a download of it is, for a reader about to ask for it.
 */
export async function GET() {
  const library = await buildLibrary();
  return Response.json({
    ...libraryAbout(library, [...imageSizes, ...deviceSizes]),
    bytes: gzipSync(JSON.stringify(library)).length,
  });
}
