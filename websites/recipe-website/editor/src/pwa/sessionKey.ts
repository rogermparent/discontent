import { createHash } from "node:crypto";

/**
 * Who a page is rendered for, without naming them: the first 16 hex of a
 * SHA-256 of the user's id. 64b's kept copies are one key's (the root
 * layout tells the worker), and 64d's shopping outbox is one key's (an
 * outbox another account left on the device is dropped, never sent).
 */
export function sessionKeyOf(userId: string): string {
  return createHash("sha256").update(userId).digest("hex").slice(0, 16);
}
