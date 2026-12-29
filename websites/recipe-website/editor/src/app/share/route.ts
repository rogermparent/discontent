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
import { shareDestination, sharedLink } from "@/pwa/shareTarget";
import { PHOTOS_LOST } from "@/pwa/sharedPhotos";

export const dynamic = "force-dynamic";

function sendTo(location: string) {
  return new Response(null, {
    status: 303,
    headers: { location, "cache-control": "no-store" },
  });
}

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return sendTo(
    shareDestination({
      title: params.get("title"),
      text: params.get("text"),
      url: params.get("url"),
    }),
  );
}

/** Words and a link fit in this; anything bigger holds a photo. */
const WORDS_MAX = 64 * 1024;

/**
 * `POST /share`: what the manifest asks for. The service worker answers it on
 * the device (`public/sw-share.js`), so this hears only a share made before the
 * worker was there. A link is taken as ever. A photo is not read: nobody has
 * signed in here, and it would be let go of with this answer anyway; the import
 * opens and asks for it.
 */
export async function POST(request: Request) {
  const lost = `/new-recipe?photos=${PHOTOS_LOST}`;
  const size = Number(request.headers.get("content-length"));
  if (!(size > 0 && size <= WORDS_MAX)) return sendTo(lost);
  const form = await request.formData().catch(() => undefined);
  if (!form) return sendTo(lost);
  const word = (part: string) => {
    const value = form.get(part);
    return typeof value === "string" ? value : null;
  };
  const shared = { title: word("title"), text: word("text"), url: word("url") };
  return sendTo(
    form
      .getAll("photos")
      .some((file) => typeof file !== "string" && file.size) &&
      !sharedLink(shared)
      ? lost
      : shareDestination(shared),
  );
}
