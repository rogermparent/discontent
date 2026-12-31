// @vitest-environment node
//
// `agent-measure.ts --wait-room`: the model is loaded once before the first
// case, and a card with no room is waited for, then said, never scored. The
// model server is `fetch` stubbed, the card and the processes are files
// (`RECIPE_DRM_DIR`, `RECIPE_PROC_DIR`), and time is counted, not spent.
import { mkdir, mkdtemp, rm, symlink, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  resetModelSizes,
  type LlmConfig,
} from "../websites/recipe-website/editor/controller/llm/client";
import {
  LOOK_MS,
  MAX_LOST_RUNS,
  RELOAD_MS,
  ROOM_DOORS,
  gpuHolders,
  noRoomMessage,
  roomFor,
  shortfallIn,
  type RoomDoors,
} from "../websites/recipe-website/editor/scripts/measureRoom";

const MODEL: LlmConfig = {
  url: "http://127.0.0.1:11434",
  model: "qwen3.5:9b",
  api: "ollama",
};
const MIB = 2 ** 20;
const TOTAL = 8_573_157_376;
const WHOLE = 6_190_000_000;
const MINUTE = 60_000;

let dir: string;
/** What others hold on the card, and what the model needs them to be under. */
let others: number;
let loadedAt: number | undefined;
let loads: number;
let clock: number;
let said: string[];

const LIMIT = 1_100_000_000;

async function card(used: number) {
  const device = join(dir, "drm/card1/device");
  await mkdir(device, { recursive: true });
  await writeFile(join(device, "mem_info_vram_used"), `${used}\n`);
  await writeFile(join(device, "mem_info_vram_total"), `${TOTAL}\n`);
}

/** A process with open handles on the card, each `[client id, KiB]`. */
async function program(
  pid: number,
  name: string,
  handles: Array<[number, number]>,
  key = "drm-memory-vram",
) {
  const at = join(dir, "proc", String(pid));
  await mkdir(join(at, "fdinfo"), { recursive: true });
  await writeFile(join(at, "stat"), `${pid} (${name}) S 1 1 1 0`);
  await writeFile(join(at, "comm"), `${name}\n`);
  await writeFile(join(at, "cmdline"), `/usr/bin/${name}\0`);
  await symlink(`/usr/lib/${name}/${name}`, join(at, "exe"));
  await writeFile(join(at, "fdinfo/0"), "pos:\t0\nflags:\t02\n");
  for (const [index, [client, kib]] of handles.entries()) {
    await writeFile(
      join(at, "fdinfo", String(index + 3)),
      `pos:\t0\ndrm-driver:\tamdgpu\ndrm-client-id:\t${client}\ndrm-pdev:\t0000:03:00.0\n${key}:\t${kib} KiB\n`,
    );
  }
}

/** The model server: whole on the card when others leave room, else 87%. */
function server() {
  const answer = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { body?: string }) => {
      if (url.endsWith("/api/tags")) {
        return answer({ models: [{ name: MODEL.model, size: WHOLE }] });
      }
      if (url.endsWith("/api/ps")) {
        return answer({
          models:
            loadedAt === undefined
              ? []
              : [
                  {
                    name: MODEL.model,
                    size: WHOLE,
                    size_vram: loadedAt,
                    context_length: 12_288,
                  },
                ],
        });
      }
      const asked = JSON.parse(init?.body ?? "{}");
      if (asked.keep_alive === 0) loadedAt = undefined;
      else {
        loads += 1;
        loadedAt = others <= LIMIT ? WHOLE : Math.floor(WHOLE * 0.87);
        /* As on Dec 30: the server's own buffers count as another's. */
      }
      await card(
        others + (loadedAt === undefined ? 0 : loadedAt + 400_000_000),
      );
      return answer({ done: true });
    }),
  );
}

/** The real doors on the stand-ins, with time counted. `tick` runs as it passes. */
function doors(tick: () => void | Promise<void> = () => {}): RoomDoors {
  return {
    ...ROOM_DOORS,
    log: async () =>
      others > LIMIT
        ? `common_params_fit_impl: cannot meet free memory target of 1939 MiB, need to reduce device memory by ${Math.ceil((others - LIMIT) / MIB)} MiB\n`
        : "",
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
      vi.setSystemTime(clock);
      await tick();
      await card(others);
    },
    say: (line) => said.push(line),
  };
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "measure-room-"));
  vi.stubEnv("RECIPE_DRM_DIR", join(dir, "drm"));
  vi.stubEnv("RECIPE_PROC_DIR", join(dir, "proc"));
  vi.stubEnv("RECIPE_GPU_LANE_WATCH", "0");
  vi.useFakeTimers({ toFake: ["Date"] });
  clock = Date.now();
  loadedAt = undefined;
  loads = 0;
  said = [];
  others = LIMIT + 29 * MIB;
  resetModelSizes();
  await mkdir(join(dir, "proc"), { recursive: true });
  await card(others);
  server();
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetModelSizes();
  await rm(dir, { recursive: true, force: true });
});

describe("roomFor", () => {
  it("goes straight on when the model fits, having loaded it once", async () => {
    others = LIMIT;
    await card(others);
    expect(
      await roomFor(MODEL, 12_288, 10 * MINUTE, doors()).wait(),
    ).toBeUndefined();
    expect(loads).toBe(1);
    expect(loadedAt).toBe(WHOLE);
    expect(said).toEqual([]);
  });

  it("says what is missing and who holds the card, and goes on once enough is given back", async () => {
    await program(100, "firefox", [
      [7, 400_000],
      [8, 200_000],
    ]);
    const start = clock;
    const room = roomFor(
      MODEL,
      12_288,
      10 * MINUTE,
      doors(() => {
        if (clock - start >= 2 * MINUTE) others = LIMIT - 1;
      }),
    );
    expect(await room.wait()).toBeUndefined();
    /* Loaded for the look and once more when it paid, not at every look. */
    expect(loads).toBe(2);
    expect(clock - start).toBe(2 * MINUTE);
    expect(said[0]).toBe(
      "qwen3.5:9b is 30 MB short of fitting on the graphics card (its server keeps 2.0 GB free). Holding the card: firefox 614 MB, 516 MB more by the desktop itself or programs that can't be read. Waiting up to 10 min for room.",
    );
    expect(said[1]).toBe("qwen3.5:9b fits now, after 120 s");
  });

  it("ends when the time is up with the model unloaded, trying a load every few minutes at most", async () => {
    const start = clock;
    const left = await roomFor(MODEL, 12_288, 10 * MINUTE, doors()).wait();
    expect(left).toMatchObject({
      model: MODEL.model,
      missingBytes: 29 * MIB,
      othersBytes: LIMIT + 29 * MIB,
    });
    expect(clock - start).toBeLessThanOrEqual(10 * MINUTE);
    expect(clock - start).toBeGreaterThan(10 * MINUTE - 2 * LOOK_MS);
    expect(loads).toBe(1 + Math.floor((10 * MINUTE) / RELOAD_MS));
    expect(loadedAt).toBeUndefined();
  });

  it("a card far too full is refused with no load at all, and looked at until it is not", async () => {
    others = 4_000_000_000;
    await card(others);
    const start = clock;
    const room = roomFor(
      MODEL,
      12_288,
      10 * MINUTE,
      doors(() => {
        if (clock - start >= MINUTE) others = LIMIT;
      }),
    );
    expect(await room.wait()).toBeUndefined();
    expect(loads).toBe(1);
    expect(said[0]).toMatch(/^qwen3\.5:9b is 2\.6 GB short/);
  });

  it("waits no longer in all than it was given, and gives up on a card that keeps losing the model", async () => {
    const start = clock;
    const room = roomFor(MODEL, 12_288, 3 * MINUTE, doors());
    expect(await room.wait()).toBeDefined();
    const waited = clock - start;
    expect(await room.again()).toBeDefined();
    expect(clock - start).toBe(waited);
    /* Room again: the lost run is done again, but not for ever. */
    others = LIMIT;
    await card(others);
    vi.setSystemTime((clock += 2 * MINUTE));
    for (let lost = 1; lost < MAX_LOST_RUNS; lost += 1) {
      expect(await room.again()).toBeUndefined();
    }
    expect((await room.again())?.why).toBe("it lost its place 4 times");
  });

  it("asks nothing of a hosted model", async () => {
    const hosted: LlmConfig = { url: "", model: "claude", api: "anthropic" };
    expect(await roomFor(hosted, 0, MINUTE, doors()).wait()).toBeUndefined();
    expect(loads).toBe(0);
  });
});

describe("gpuHolders", () => {
  it("adds up each program's handles, a shared one once, most first, and leaves the model server out", async () => {
    await program(100, "firefox", [
      [7, 400_000],
      [8, 200_000],
    ]);
    await program(101, "firefox", [[8, 200_000]]);
    await program(200, "chromium", [[9, 700_000]], "drm-resident-vram");
    await program(300, "ollama", [[10, 900_000]]);
    await program(400, "idle", [[11, 12]]);
    expect(await gpuHolders()).toEqual([
      { name: "chromium", bytes: 700_000 * 1024 },
      { name: "firefox", bytes: 600_000 * 1024 },
    ]);
  });

  it("reads nothing, and throws nothing, where there is nothing to read", async () => {
    expect(
      await gpuHolders({ proc: join(dir, "none"), drm: join(dir, "none") }),
    ).toEqual([]);
  });
});

it("the shortfall is the newest load's; unknown is said as such", () => {
  const line = (target: number, by: number) =>
    `common_params_fit_impl: cannot meet free memory target of ${target} MiB, need to reduce device memory by ${by} MiB\n`;
  expect(shortfallIn(line(1939, 29) + line(1939, 10))).toEqual({
    reserveBytes: 1939 * MIB,
    missingBytes: 10 * MIB,
  });
  expect(shortfallIn("")).toEqual({});
  expect(
    noRoomMessage({
      model: "m",
      othersBytes: 0,
      holders: [],
      why: "m loaded only 87% on the GPU",
    }),
  ).toBe(
    "m does not fit on the graphics card (m loaded only 87% on the GPU). Nothing else was seen holding it.",
  );
});
