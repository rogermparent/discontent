import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  heardTimer,
  readHeardTimers,
} from "../websites/recipe-website/editor/src/pwa/timerNotifications";
import { clearSeenAlerts } from "../websites/recipe-website/editor/src/pwa/seenAlerts";

/*
 * The page's side of what was answered on a notification: import and curator
 * alerts closed once seen here or on another device, and a timer's "+5 min".
 */
const alert = (tag: string, url: string, at: number | undefined = 1000) => ({
  tag,
  data: { url, at },
  close: vi.fn(),
});
let showing: ReturnType<typeof alert>[];
const post = vi.fn();

beforeEach(() => {
  showing = [];
  vi.stubGlobal("navigator", {
    serviceWorker: {
      getRegistration: async () => ({ getNotifications: async () => showing }),
    },
  });
  post.mockReset();
  vi.stubGlobal("fetch", post);
  window.history.replaceState(null, "", "/recipe/onion-soup?x=1");
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("alerts seen", () => {
  it("asks nothing with none showing, a timer's aside", async () => {
    await clearSeenAlerts();
    showing = [
      { ...alert("timer:/recipe/onion-soup:step-1-0", "/"), data: {} as never },
    ];
    await clearSeenAlerts();
    expect(post).not.toHaveBeenCalled();
  });

  it("closes the page's own and tells the editor, and those seen elsewhere", async () => {
    const mine = alert("import:01JOB", "/recipe/onion-soup");
    const elsewhere = alert("import:02JOB", "/recipe/pie");
    const waiting = alert("curator-waiting", "/curator", 3000);
    showing = [mine, elsewhere, waiting];
    post.mockResolvedValue(
      Response.json({
        seen: [
          { tag: "import:02JOB", at: 1000 },
          { tag: "curator-waiting", at: 2000 },
        ],
      }),
    );
    await clearSeenAlerts();
    expect(JSON.parse(post.mock.calls[0][1].body)).toEqual({
      seen: [{ tag: "import:01JOB", at: 1000 }],
    });
    expect(mine.close).toHaveBeenCalled();
    expect(elsewhere.close).toHaveBeenCalled();
    expect(waiting.close).not.toHaveBeenCalled();
  });

  it("leaves the rest when the editor is out of reach", async () => {
    const other = alert("import:02JOB", "/recipe/pie");
    showing = [other];
    post.mockRejectedValue(new Error("offline"));
    await expect(clearSeenAlerts()).resolves.toBeUndefined();
    expect(other.close).not.toHaveBeenCalled();
  });
});

describe("a timer answered on its notification", () => {
  const kept = {
    timer: "step-1-0",
    url: "/recipe/pie?cook=1",
    run: "1000",
    was: ["500", 7],
    gone: false,
    next: "301000",
  };

  it("reads its runs and the one it goes on as", async () => {
    const heard = {
      id: "/recipe/pie#step-1-0",
      run: "1000",
      was: ["500"],
      gone: false,
      next: "301000",
    };
    expect(heardTimer(kept)).toEqual(heard);
    expect(heardTimer({ ...kept, next: "soon" })).not.toHaveProperty("next");
    vi.stubGlobal("caches", {
      has: async () => true,
      open: async () => ({
        keys: async () => ["one"],
        match: async () => Response.json(kept),
      }),
    });
    expect(await readHeardTimers()).toEqual([heard]);
  });
});
