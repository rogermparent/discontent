import { readGuestMenuScript } from "recipe-website-common/components/GuestMenu/script";

export const dynamic = "force-static";

/** `/menu/menu.js`: the guests' menu's one script. */
export async function GET() {
  return new Response(await readGuestMenuScript(), {
    headers: { "content-type": "text/javascript; charset=utf-8" },
  });
}
