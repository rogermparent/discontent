// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- it has no types to import
/// <reference path="../web-push.d.ts" />
/**
 * The devices that want to be told when a timer ends, and telling them: a Web
 * Push, through the browser's own push service, is what wakes a phone that is
 * locked or has closed the app. So the server has to reach the internet.
 *
 * Its keys are made the first time and kept beside the devices, so there is
 * nothing to set up. The private one is never sent or said anywhere.
 */
import { createHash } from "node:crypto";
import path from "node:path";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { z } from "zod";
import { allowedPushEndpoint, pushAgent } from "./endpoint";
import { inTurn, readJson, writePrivateJson } from "./files";

/** Whose sign-in turned a device on, where the site has people signed in. */
const Owner = z.object({ user: z.string(), session: z.string() });
export type PhoneOwner = z.infer<typeof Owner>;

export const Subscription = z.object({
  endpoint: z
    .string()
    .max(2048)
    .refine((endpoint) => allowedPushEndpoint(endpoint)),
  keys: z.object({
    p256dh: z.string().regex(/^[\w=-]{16,200}$/),
    auth: z.string().regex(/^[\w=-]{8,100}$/),
  }),
});
const isZone = (zone: string) => {
  try {
    return !!new Intl.DateTimeFormat("en", { timeZone: zone });
  } catch {
    return false;
  }
};
/** What a device asks to be told of besides timers; the site tells it. */
export const PhoneWishes = z.object({
  /** Where it is, for what is due at a time of day there. */
  zone: z.string().max(60).refine(isZone).optional(),
  /** When what is due on a day, with no time, rings; none: it never does. */
  due: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable()
    .optional(),
});
const Phone = Subscription.extend({
  ...PhoneWishes.shape,
  owner: Owner.optional(),
});
export type Phone = z.infer<typeof Phone>;

const Keys = z.object({ publicKey: z.string(), privateKey: z.string() });

/** The oldest goes when there are more. */
const PHONES_MAX = 50;
/** Who a push service would write to about this app; Apple's insists on one. */
const SUBJECT = "https://github.com/rogermparent/discontent";

export interface PhonesOptions {
  folder: string;
  /** Whether that sign-in still stands: a phone that was signed out is quiet. */
  signedIn?: (owner: PhoneOwner) => Promise<boolean>;
  post?: typeof sendNotification;
}

export class Phones {
  private readonly turn = inTurn();
  private readonly file: string;
  private keys?: Promise<z.infer<typeof Keys>>;
  private silent = false;

  constructor(private readonly options: PhonesOptions) {
    this.file = path.join(options.folder, "phones.json");
  }

  private getKeys() {
    return (this.keys ??= (async () => {
      const file = path.join(this.options.folder, "push-keys.json");
      const kept = Keys.safeParse(await readJson(file));
      if (kept.success) return kept.data;
      const made = generateVAPIDKeys();
      await writePrivateJson(file, made);
      return made;
    })().catch((error) => {
      this.keys = undefined;
      throw error;
    }));
  }

  /** What a browser subscribes with. */
  async publicKey(): Promise<string> {
    return (await this.getKeys()).publicKey;
  }

  async list(): Promise<Phone[]> {
    const kept = await readJson(this.file);
    return (Array.isArray(kept) ? kept : []).flatMap(
      (one) => Phone.safeParse(one).data ?? [],
    );
  }

  private change(change: (phones: Phone[]) => Phone[]): Promise<void> {
    return this.turn(async () => {
      const phones = await this.list();
      const next = change(phones);
      if (JSON.stringify(next) !== JSON.stringify(phones)) {
        await writePrivateJson(this.file, next);
      }
    });
  }

  keep(phone: Phone): Promise<void> {
    return this.change((phones) => {
      const there = phones.findIndex((one) => one.endpoint === phone.endpoint);
      return there < 0
        ? [...phones, phone].slice(-PHONES_MAX)
        : phones.with(there, phone);
    });
  }

  forget(endpoints: readonly string[]): Promise<void> {
    return this.change((phones) =>
      phones.filter(({ endpoint }) => !endpoints.includes(endpoint)),
    );
  }

  /** Tell every device of a timer. */
  async tell(message: { timer: { id: string } }, seconds: number) {
    await Promise.all(
      (await this.list()).map((phone) =>
        this.send(phone, message, message.timer.id, seconds),
      ),
    );
  }

  /**
   * Tell one device; whether that is over with, or worth another try. Never
   * throws: a phone that can't be told holds up no other, and one whose push
   * service has let go of it is forgotten.
   */
  async send(
    { endpoint, keys, owner }: Phone,
    message: object,
    /** Of those about one thing a phone missed while it was off, the last. */
    about: string,
    /** How long the push service keeps it for a phone that is off. */
    seconds: number,
  ): Promise<boolean> {
    const { signedIn = async () => true, post = sendNotification } =
      this.options;
    try {
      if (owner && !(await signedIn(owner))) return true;
      await post({ endpoint, keys }, JSON.stringify(message), {
        vapidDetails: { subject: SUBJECT, ...(await this.getKeys()) },
        topic: createHash("sha256").update(about).digest("hex").slice(0, 32),
        TTL: seconds,
        urgency: "high",
        timeout: 15_000,
        agent: pushAgent(),
      });
      this.silent = false;
      return true;
    } catch (error) {
      const { statusCode, code } = error as {
        statusCode?: number;
        code?: string;
      };
      if (statusCode === 404 || statusCode === 410) {
        await this.forget([endpoint]);
        return true;
      }
      if (!this.silent) {
        /* Once, until one gets through. The address is a secret. */
        this.silent = true;
        console.warn(
          `[timers] a phone wasn't told: ${new URL(endpoint).host} ${statusCode ?? code ?? "failed"}`,
        );
      }
      return false;
    }
  }
}
