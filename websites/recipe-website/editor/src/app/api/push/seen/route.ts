/**
 * Import and curator alerts seen on a device (`controller/push/seen.ts`).
 *
 * `POST {seen: [{tag, at}]}` — these were opened, swiped away, or their page
 * was; none is fine, to ask. Answers `{seen}`: all that any device may close.
 */
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { requirePushUser } from "recipe-editor/controller/push/request";
import {
  markSeen,
  parseSeen,
  seenAlerts,
} from "recipe-editor/controller/push/seen";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await requirePushUser(request);
    const body = (await readJsonBody(request)) as { seen?: unknown };
    await markSeen(parseSeen(body?.seen));
    return Response.json(
      { seen: await seenAlerts() },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
