import { SHOPPING_OWNER_HEADER } from "recipe-website-common/util/shoppingOutbox";
import { auth } from "@/auth";
import { sessionKeyOf } from "./sessionKey";

/**
 * A device's outbox for another account than the one signed in here: the
 * 409 to answer, or `undefined` (no header, or the same account).
 */
export async function ownerRefusal(
  request: Request,
): Promise<Response | undefined> {
  const claimed = request.headers.get(SHOPPING_OWNER_HEADER)?.trim();
  if (claimed === undefined) return undefined;
  const session = await auth();
  if (session && sessionKeyOf(session.user.id) === claimed) return undefined;
  return Response.json(
    {
      error: {
        code: "owner",
        message:
          "These shopping-list changes were made on this device by another account. Nothing was changed.",
      },
    },
    { status: 409 },
  );
}
