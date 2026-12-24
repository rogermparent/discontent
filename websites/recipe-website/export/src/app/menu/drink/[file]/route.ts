import {
  readGuestDrink,
  readGuestDrinkSlugs,
} from "recipe-website-common/controller/data/readDrinkMenu";

export const dynamic = "force-static";

const EXTENSION = ".json";

/**
 * `/menu/drink/<slug>.json`: what the guests' menu says about one drink. A
 * file each, so a guest's phone asks only for what is on the menu.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> },
) {
  const { file } = await params;
  const drink = await readGuestDrink(file.slice(0, -EXTENSION.length));
  return Response.json(drink, { status: drink ? 200 : 404 });
}

/** Never empty: `output: "export"` rejects a route with no params. */
export async function generateStaticParams() {
  const slugs = await readGuestDrinkSlugs();
  return (slugs.length > 0 ? slugs : ["_"]).map((slug) => ({
    file: `${slug}${EXTENSION}`,
  }));
}
