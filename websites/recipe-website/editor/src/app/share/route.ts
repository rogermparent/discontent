/**
 * `GET /share` — the installed app's share target (65h, the manifest's
 * `share_target`). Sharing a recipe from another app opens it with the
 * share's `title`, `text` and `url`; it answers a redirect to the import a
 * pasted link uses, the link filled in (`shareDestination`): the person
 * presses Import there, then reviews and saves. Nothing is fetched or
 * written here, so a reload or a replay starts nothing.
 *
 * No sign-in here: `/new-recipe` sends a signed-out person through
 * `/login` and back to the same address, link and all. The redirect's
 * `Location` is a path, so it stays on the host the app was installed from.
 */
import { shareDestination } from "@/pwa/shareTarget";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return new Response(null, {
    status: 303,
    headers: {
      location: shareDestination({
        title: params.get("title"),
        text: params.get("text"),
        url: params.get("url"),
      }),
      "cache-control": "no-store",
    },
  });
}
