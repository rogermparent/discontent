/**
 * The one address the page and the service worker ask, whatever about: `POST`
 * what was done here and get every timer back, `PUT` this device to be told of
 * them, `DELETE` it to be left alone. Who may ask is the site's to say first.
 */
import { z } from "zod";
import { ChangeSchema, TimerBoard, type TimerNews } from "./board";
import {
  Phones,
  PhoneWishes,
  Subscription,
  type PhoneOwner,
  type PhonesOptions,
} from "./phones";

export interface HomeTimers {
  board: TimerBoard;
  phones: Phones;
}

export function createHomeTimers(options: PhonesOptions): HomeTimers {
  const phones = new Phones(options);
  const tell = (news: TimerNews, seconds: number) => phones.tell(news, seconds);
  return { phones, board: new TimerBoard({ folder: options.folder, tell }) };
}

const Changes = z.object({
  sentAt: z.number(),
  changes: z.array(ChangeSchema).max(100),
});

export async function answerTimers(
  request: Request,
  { board, phones }: HomeTimers,
  owner?: PhoneOwner,
): Promise<Response> {
  const body: unknown = await request.json().catch(() => undefined);
  const lost = Response.json({ error: "Not understood." }, { status: 400 });
  if (request.method === "POST") {
    const { data } = Changes.safeParse(body);
    if (!data) return lost;
    const timers = await board.change(data.changes, data.sentAt);
    return Response.json({
      now: Date.now(),
      timers,
      key: await phones.publicKey(),
    });
  }
  if (request.method === "DELETE") {
    const { data } = Subscription.pick({ endpoint: true }).safeParse(body);
    if (!data) return lost;
    await phones.forget([data.endpoint]);
  } else {
    const { data } = Subscription.extend(PhoneWishes.shape).safeParse(body);
    if (!data) return lost;
    await phones.keep({ ...data, ...(owner ? { owner } : {}) });
  }
  return Response.json({ ok: true });
}
