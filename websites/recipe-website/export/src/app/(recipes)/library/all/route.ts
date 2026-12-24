import { buildLibrary } from "../../../../library";

export const dynamic = "force-static";

/**
 * Every recipe, plan and term as one file (72a), for the installed editor to
 * read when the editor is out of reach: everything in it is on this site's
 * pages already. `public/_headers` lets another address read it.
 */
export async function GET() {
  return Response.json(await buildLibrary());
}
