/**
 * `/api/bar`: the host's side of the bar at home (`docs/drinks-menu.md`).
 * Guests never come here: their phones talk to the bar's own small server.
 *
 * - `GET`: whether it is open, its address, and the orders.
 * - `POST {action}`: `open` and `menu` (with `menu: {title, also, drinks}`,
 *   and for `open` the `place`), `ready` and `waiting` and `remove` (with an
 *   order's `id`), and `close`. Each answers with the bar as it is then.
 */
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import {
  barView,
  changeBarMenu,
  closeBar,
  markOrder,
  openBar,
  removeOrder,
} from "recipe-editor/controller/bar";
import { ValidationError } from "recipe-editor/controller/curation/errors";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { editorTheme } from "@/pwa/editorTheme";
import { readSettings } from "@/settings";
import type { BarMenu, BarView } from "recipe-website-common/util/bar";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

function readMenu(value: unknown): BarMenu {
  const { title, also, drinks } = (value ?? {}) as Partial<BarMenu>;
  if (
    typeof title !== "string" ||
    typeof also !== "string" ||
    !Array.isArray(drinks) ||
    !drinks.every((slug) => typeof slug === "string")
  ) {
    throw new ValidationError("menu needs a title, also and drinks (slugs)");
  }
  return { title, also, drinks };
}

function readId(value: unknown): string {
  if (typeof value !== "string") throw new ValidationError("id is required");
  return value;
}

async function act(body: Record<string, unknown>): Promise<BarView> {
  switch (body.action) {
    case "open": {
      const { theme } = await readSettings();
      return openBar(readMenu(body.menu), {
        theme: editorTheme(theme),
        ...(typeof body.place === "string" ? { place: body.place } : {}),
      });
    }
    case "menu":
      return changeBarMenu(readMenu(body.menu));
    case "ready":
      return markOrder(readId(body.id), true);
    case "waiting":
      return markOrder(readId(body.id), false);
    case "remove":
      return removeOrder(readId(body.id));
    case "close":
      return closeBar();
    default:
      throw new ValidationError(
        "action must be open, menu, ready, waiting, remove or close",
      );
  }
}

export async function GET(request: Request) {
  try {
    await requireCurationContext(request, { need: "read" });
    return Response.json(await barView(), { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireCurationContext(request);
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    return Response.json(await act(body ?? {}), { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
