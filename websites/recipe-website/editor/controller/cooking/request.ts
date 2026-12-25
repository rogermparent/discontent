import { isSameOriginRequest } from "@discontent/auth/origin";
import { auth } from "@/auth";
import { sessionKeyOf } from "@/pwa/sessionKey";
import { UnauthenticatedError } from "../curation/errors";

/**
 * Who is cooking: a person signed in to this editor, from one of its own
 * pages. An API token cooks nothing.
 */
export async function requireCookingUser(
  request: Request,
): Promise<{ user: string; owner: string }> {
  if (!isSameOriginRequest(request)) throw new UnauthenticatedError();
  const session = await auth();
  const user = session?.user?.email;
  if (!user || !session?.user.id) throw new UnauthenticatedError();
  return { user, owner: sessionKeyOf(session.user.id) };
}
