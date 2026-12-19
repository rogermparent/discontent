/**
 * 69n: who may use `/api/push/*` — a person signed in to this editor, from
 * one of its own pages (the session cookie and 47e's same-origin check). An
 * API token never manages a browser's notifications. Without push set up
 * every route answers 404, as if it were not there.
 */
import { isSameOriginRequest } from "@discontent/auth/origin";
import { auth } from "@/auth";
import { NotFoundError, UnauthenticatedError } from "../curation/errors";
import { pushConfig, type PushConfig } from "./config";
import { sessionHash, type PushOwner } from "./store";

/**
 * The signed-in user (email, id and a hash of this session) and the push
 * setup, or a thrown 404 / 401.
 */
export async function requirePushUser(
  request: Request,
): Promise<PushOwner & { config: PushConfig }> {
  const config = pushConfig();
  if (!config) {
    throw new NotFoundError(
      "Push notifications are not set up on this editor.",
    );
  }
  if (!isSameOriginRequest(request)) throw new UnauthenticatedError();
  const session = await auth();
  const user = session?.user?.email;
  if (!session || !user || !session.user.id || !session.session?.id) {
    throw new UnauthenticatedError();
  }
  return {
    user,
    userId: session.user.id,
    session: sessionHash(session.session.id),
    config,
  };
}
