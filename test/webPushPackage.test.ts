// @vitest-environment node
//
// Wave 2c: `web-push` 4 itself, unmocked (the 69n suites mock it). 4.0 is
// ESM-only with named exports; these check what `controller/push/send.ts`
// depends on, against a local server and no push service:
//
// - the request: aes128gcm encryption a device can decrypt, the VAPID
//   `Authorization`, the TTL and Urgency `send.ts` sets;
// - the error a push service's 410 / 404 answer rejects with (`statusCode`,
//   `body`), which `sendPush` reads to drop a gone device;
// - the guarded agent: web-push 4 still sends through the `agent` it is
//   given, so `pushAgent()`'s DNS step still refuses a private address
//   (`EPUSHREFUSED` is that step's own code).
//
// The local server is plain HTTP: web-push always calls `https.request`, so
// the test's agent (an `https.Agent`, which web-push checks for) hands it a
// TCP socket to the fixture server instead of a TLS one.

import { createECDH, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { Agent } from "node:https";
import net, { type AddressInfo } from "node:net";
import ece from "http_ece";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateVAPIDKeys, sendNotification } from "web-push";

import { pushAgent } from "../websites/recipe-website/editor/controller/push/endpoint";

interface Received {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: Buffer;
}

let server: Server;
let port: number;
let received: Received[];
/** What the fixture push service answers next. */
let answer: { status: number; body: string };

/** An `https.Agent` whose connections go, in plain TCP, to the fixture server. */
class FixtureAgent extends Agent {
  override createConnection(): net.Socket {
    return net.connect(port, "127.0.0.1");
  }
}

beforeAll(async () => {
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({
        method: request.method ?? "",
        url: request.url ?? "",
        headers: request.headers,
        body: Buffer.concat(chunks),
      });
      response.writeHead(answer.status, { "content-type": "text/plain" });
      response.end(answer.body);
    });
  });
  await new Promise<void>((done) =>
    server.listen(0, "127.0.0.1", () => done()),
  );
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

beforeEach(() => {
  received = [];
  answer = { status: 201, body: "" };
});

/** A browser's side of a subscription: its key pair and auth secret. */
function device() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh,
    auth,
    subscription: {
      endpoint: "https://fcm.googleapis.com/fcm/send/device-token",
      keys: {
        p256dh: ecdh.getPublicKey().toString("base64url"),
        auth: auth.toString("base64url"),
      },
    },
  };
}

const vapid = generateVAPIDKeys();
const vapidDetails = {
  subject: "mailto:push@example.com",
  publicKey: vapid.publicKey,
  privateKey: vapid.privateKey,
};

describe("web-push 4 (wave 2c)", () => {
  it("makes VAPID keys: a P-256 public point and a 32-byte private key, base64url", () => {
    const keys = generateVAPIDKeys();
    expect(keys.publicKey).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(keys.privateKey).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(Buffer.from(keys.publicKey, "base64url")).toHaveLength(65);
    expect(Buffer.from(keys.privateKey, "base64url")).toHaveLength(32);
  });

  it("sends what send.ts asks: aes128gcm the device decrypts, VAPID auth, TTL and Urgency", async () => {
    const { ecdh, auth, subscription } = device();
    const payload = JSON.stringify({ v: 1, kind: "timers", title: "Done" });
    const result = await sendNotification(subscription, payload, {
      vapidDetails,
      TTL: 600,
      urgency: "high",
      timeout: 15_000,
      agent: new FixtureAgent(),
    });
    expect(result.statusCode).toBe(201);
    expect(received).toHaveLength(1);
    const [request] = received;
    expect(request.method).toBe("POST");
    expect(request.url).toBe("/fcm/send/device-token");
    expect(request.headers.host).toBe("fcm.googleapis.com");
    expect(request.headers.ttl).toBe("600");
    expect(request.headers.urgency).toBe("high");
    expect(request.headers["content-encoding"]).toBe("aes128gcm");
    expect(request.headers.authorization).toMatch(
      new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${vapid.publicKey}$`),
    );
    /* Encrypted on the wire; the device's keys open it. */
    expect(request.body.includes(Buffer.from("Done"))).toBe(false);
    const opened = ece.decrypt(request.body, {
      version: "aes128gcm",
      privateKey: ecdh,
      authSecret: auth,
    });
    expect(opened.toString("utf8")).toBe(payload);
  });

  it("rejects a gone subscription with its status and body, as sendPush reads them", async () => {
    const { subscription } = device();
    for (const status of [410, 404]) {
      answer = { status, body: "subscription expired" };
      const error = await sendNotification(subscription, "x", {
        vapidDetails,
        TTL: 60,
        agent: new FixtureAgent(),
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      expect(error).toMatchObject({
        statusCode: status,
        body: "subscription expired",
        endpoint: subscription.endpoint,
      });
    }
  });

  it("sends through the agent it is given: pushAgent refuses a name that resolves private", async () => {
    const { subscription } = device();
    const error = await sendNotification(
      { ...subscription, endpoint: "https://localhost/fcm/send/x" },
      "x",
      { vapidDetails, TTL: 60, timeout: 5_000, agent: pushAgent() },
    ).catch((caught: unknown) => caught);
    /* Only pushAgent's DNS step says EPUSHREFUSED: a dropped agent would dial. */
    expect(error).toMatchObject({ code: "EPUSHREFUSED" });
  });
});
