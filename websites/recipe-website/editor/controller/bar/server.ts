/**
 * The bar's own small server: all that a guest's phone can reach at home.
 *
 * It is not the editor. It listens on a port of its own, only while the bar
 * is open, only on this machine's home address, and it answers four things: the
 * menu's page and script, the drinks on it, their photos, and orders. There is
 * no path from it to a recipe, a page or an API of the app: whatever isn't one
 * of those four is "not found" (`docs/drinks-menu.md` › The bar).
 */
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import path from "node:path";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { keptFileResponse } from "@discontent/cms/fs/keptFileResponse";
import { resolveWithin } from "@discontent/cms/fs/resolveWithin";
import { guestMenuPage } from "recipe-website-common/components/GuestMenu/page";
import { readGuestMenuScript } from "recipe-website-common/components/GuestMenu/script";
import { makeAskedForCopy } from "recipe-website-common/controller/photoCopies";
import { waitingOrders } from "recipe-website-common/util/bar";
import {
  LINE_LIMIT,
  ORDER_ID,
  ORDERS_LIMIT,
  orderStanding,
  readOrder,
} from "./orders";
import { isAtHome } from "./places";
import { changeBar, readBar, type BarFile } from "./store";

const BODY_LIMIT = 8 * 1024;
/** Orders one phone may send in ten minutes. */
const PER_PHONE = 12;
const PER_PHONE_MS = 10 * 60_000;

const SAFE = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};

const NOT_HERE =
  '<!doctype html><html lang="en"><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1">' +
  "<title>Drinks</title>" +
  '<body style="font:18px/1.5 system-ui;margin:3rem 1.5rem;text-align:center">' +
  "<p>This code has finished. Ask your host for the new one.</p>";

function answer(
  response: ServerResponse,
  status: number,
  type: string,
  body: string,
) {
  response.writeHead(status, { ...SAFE, "content-type": type });
  response.end(body);
}
const json = (response: ServerResponse, status: number, body: unknown) =>
  answer(
    response,
    status,
    "application/json; charset=utf-8",
    JSON.stringify(body),
  );
const notHere = (response: ServerResponse) =>
  answer(response, 404, "text/html; charset=utf-8", NOT_HERE);

/** The photos of the drinks on the menu, and no others. */
export function menuPhotos({ drinks }: Pick<BarFile, "drinks">): Set<string> {
  return new Set(
    drinks.flatMap(({ photo }) =>
      photo
        ? [
            photo.src,
            ...(photo.srcSet ?? "")
              .split(",")
              .map((each) => each.trim().split(/\s+/)[0])
              .filter(Boolean),
          ]
        : [],
    ),
  );
}

async function servePhoto(
  address: string,
  request: IncomingMessage,
  response: ServerResponse,
) {
  const directory = getContentDirectory();
  const copies = path.resolve(
    /*turbopackIgnore: true*/ directory,
    "transformed-images",
  );
  const asked = decodeURIComponent(address.slice("/image/".length));
  const file = resolveWithin(copies, asked, "image path");
  await makeAskedForCopy(directory, path.relative(copies, file));
  const found = await keptFileResponse(
    new Request("http://bar/", {
      headers: { "if-none-match": request.headers["if-none-match"] ?? "" },
    }),
    file,
  );
  response.writeHead(found.status, {
    ...SAFE,
    ...Object.fromEntries(found.headers),
  });
  response.end(Buffer.from(await found.arrayBuffer()));
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > BODY_LIMIT) return undefined;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    return undefined;
  }
}

/** Counts a phone's orders; false once it has sent too many. */
function mayOrder(sent: Map<string, number[]>, phone: string): boolean {
  const since = Date.now() - PER_PHONE_MS;
  const lately = (sent.get(phone) ?? []).filter((at) => at > since);
  if (lately.length >= PER_PHONE) return false;
  sent.set(phone, [...lately, Date.now()]);
  return true;
}

async function takeOrder(
  request: IncomingMessage,
  response: ServerResponse,
  sent: Map<string, number[]>,
) {
  /*
   * A page of another site, open on a guest's phone, can't send this type
   * without asking first, and nothing here answers that question.
   */
  const type = request.headers["content-type"] ?? "";
  const origin = request.headers.origin;
  if (
    !/^application\/json\b/i.test(type) ||
    (origin && origin !== `http://${request.headers.host}`)
  ) {
    return json(response, 403, { error: "Open the menu to order." });
  }
  const body = await readBody(request);
  let status = 404;
  let told: unknown = {};
  await changeBar((bar) => {
    const reading = readOrder(body, bar.drinks);
    if (reading.problem) {
      status = reading.problem === "gone" ? 409 : 400;
      told = {
        error:
          reading.problem === "gone"
            ? "Something on that has run out."
            : "The bar couldn’t read that. Ask your host.",
      };
      return undefined;
    }
    const { order } = reading;
    /* Sent again because the answer got lost: it is in line already. */
    if (bar.orders.some(({ id }) => id === order.id)) {
      status = 200;
      told = orderStanding(order.id, bar.orders);
      return undefined;
    }
    if (
      waitingOrders(bar.orders).length >= LINE_LIMIT ||
      bar.orders.length >= ORDERS_LIMIT ||
      !mayOrder(sent, request.socket.remoteAddress ?? "")
    ) {
      status = 429;
      told = { error: "The bar is swamped. Try again in a few minutes." };
      return undefined;
    }
    const orders = [...bar.orders, { ...order, at: Date.now() }];
    status = 201;
    told = orderStanding(order.id, orders);
    return { ...bar, orders };
  });
  return json(response, status, told);
}

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  sent: Map<string, number[]>,
): Promise<void> {
  const get = request.method === "GET" || request.method === "HEAD";
  const { pathname, searchParams } = new URL(
    request.url ?? "/",
    "http://bar.invalid",
  );
  const bar = await readBar();
  if (!bar) return notHere(response);
  if (get && pathname === "/menu/menu.js") {
    return answer(
      response,
      200,
      "text/javascript; charset=utf-8",
      await readGuestMenuScript(),
    );
  }
  if (get && pathname.startsWith("/image/")) {
    return menuPhotos(bar).has(pathname)
      ? servePhoto(pathname, request, response)
      : notHere(response);
  }
  const [, key, part, more] = pathname.split("/");
  if (key !== bar.key || more !== undefined) return notHere(response);
  if (get && !part) {
    return answer(
      response,
      200,
      "text/html; charset=utf-8",
      guestMenuPage(bar.theme, { bar: true }),
    );
  }
  if (get && part === "menu") {
    const { title, also, drinks } = bar;
    return json(response, 200, { title, also, drinks });
  }
  if (get && part === "orders") {
    const ids = (searchParams.get("ids") ?? "")
      .split(",")
      .filter((id) => ORDER_ID.test(id))
      .slice(0, 50);
    return json(response, 200, {
      orders: ids.map((id) => orderStanding(id, bar.orders)),
    });
  }
  if (request.method === "POST" && part === "orders") {
    return takeOrder(request, response, sent);
  }
  return notHere(response);
}

/** A server for the open bar, not listening yet. */
export function barServer(): Server {
  const sent = new Map<string, number[]>();
  const server = createServer(
    { requestTimeout: 15_000, headersTimeout: 10_000 },
    (request, response) => {
      handle(request, response, sent).catch((error: unknown) => {
        const missing =
          (error as NodeJS.ErrnoException)?.code === "ENOENT" ||
          error instanceof URIError;
        if (!missing) console.error("[bar]", error);
        if (response.headersSent) response.destroy();
        else if (missing) notHere(response);
        else json(response, 500, { error: "The bar had a problem." });
      });
    },
  );
  server.maxConnections = 200;
  /* Someone from outside, should a router ever be set to let them in. */
  server.on("connection", (socket) => {
    if (!isAtHome(socket.remoteAddress)) socket.destroy();
  });
  return server;
}
