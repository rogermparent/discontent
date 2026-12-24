import { libraryAbout } from "recipe-website-common/controller/data/readLibrary";
import { deviceSizes, imageSizes } from "../../../../../imageSizes.mjs";
import { buildLibrary } from "../../../../library";

export const dynamic = "force-static";

/** How new `/library/all` is, and the photo widths this site has (72a). */
export async function GET() {
  return Response.json(
    libraryAbout(await buildLibrary(), [...imageSizes, ...deviceSizes]),
  );
}
