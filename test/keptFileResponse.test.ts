// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { keptFileResponse } from "../packages/cms/fs/keptFileResponse";

let root: string;
let photo: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "kept-file-"));
  photo = path.join(root, "pie-w640q75.webp");
  writeFileSync(photo, "first photo");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const ask = (path: string, tag?: string) =>
  keptFileResponse(
    new Request("http://editor.example/image/pie", {
      headers: tag ? { "If-None-Match": tag } : {},
    }),
    path,
  );

describe("a photo the browser keeps", () => {
  it("is sent once, with what the next visit asks by", async () => {
    const response = await ask(photo);
    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "cache-control": "no-cache",
      "content-type": "image/webp",
      "content-length": "11",
      etag: expect.stringMatching(/^"\w+-\w+"$/),
    });
    expect(await response.text()).toBe("first photo");
  });

  it("isn't sent again while it is the same", async () => {
    const tag = (await ask(photo)).headers.get("etag")!;
    for (const kept of [tag, `W/${tag}`, `"other", ${tag}`]) {
      const response = await ask(photo, kept);
      expect(response.status, kept).toBe(304);
      expect(response.body).toBeNull();
      expect(response.headers.get("etag")).toBe(tag);
    }
  });

  it("is sent again once it is replaced", async () => {
    const tag = (await ask(photo)).headers.get("etag")!;
    writeFileSync(photo, "a second photo");
    const response = await ask(photo, tag);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("a second photo");
  });

  it("is missing when there is none, or a folder", async () => {
    mkdirSync(path.join(root, "folder"));
    for (const name of ["gone.webp", "folder"]) {
      await expect(ask(path.join(root, name))).rejects.toMatchObject({
        code: "ENOENT",
      });
    }
  });
});

describe("a part of a file, as a video player asks", () => {
  /* "first photo" is 11 bytes. */
  const part = (headers: Record<string, string>, method = "GET") =>
    keptFileResponse(
      new Request("http://editor.example/uploads/pie.mp4", { method, headers }),
      photo,
    );

  it("says that parts can be asked for", async () => {
    const response = await part({});
    expect(response.status).toBe(200);
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    await response.text();
  });

  it.each([
    /* Safari's first question. */
    ["bytes=0-1", "bytes 0-1/11", "fi"],
    ["bytes=0-", "bytes 0-10/11", "first photo"],
    ["bytes=6-", "bytes 6-10/11", "photo"],
    ["bytes=6-8", "bytes 6-8/11", "pho"],
    ["bytes=6-9999", "bytes 6-10/11", "photo"],
    ["bytes=10-10", "bytes 10-10/11", "o"],
    ["bytes=-5", "bytes 6-10/11", "photo"],
    ["bytes=-9999", "bytes 0-10/11", "first photo"],
  ])("answers %s", async (range, contentRange, text) => {
    const response = await part({ Range: range });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(contentRange);
    expect(response.headers.get("content-length")).toBe(String(text.length));
    expect(await response.text()).toBe(text);
  });

  it.each(["bytes=11-", "bytes=500-600", "bytes=-0"])(
    "says %s is past the end",
    async (range) => {
      const response = await part({ Range: range });
      expect(response.status).toBe(416);
      expect(response.headers.get("content-range")).toBe("bytes */11");
      expect(response.body).toBeNull();
    },
  );

  it.each([
    "bytes=0-1,4-5",
    "bytes=5-2",
    "bytes=-",
    "bytes=a-b",
    "bytes=-1-5",
    "chapters=1-2",
  ])("sends the whole file for %s", async (range) => {
    const response = await part({ Range: range });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-range")).toBeNull();
    expect(await response.text()).toBe("first photo");
  });

  it("sends the whole new file when it changed since the first part", async () => {
    const first = await part({ Range: "bytes=0-1" });
    await first.text();
    const tag = first.headers.get("etag")!;
    const modified = first.headers.get("last-modified")!;
    for (const known of [tag, modified]) {
      const response = await part({ Range: "bytes=6-", "If-Range": known });
      expect(response.status, known).toBe(206);
      await response.text();
    }
    writeFileSync(photo, "a second photo");
    const response = await part({ Range: "bytes=6-", "If-Range": tag });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("a second photo");
  });

  it("answers a HEAD with the size and no body", async () => {
    const response = await part({ Range: "bytes=0-1" }, "HEAD");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("11");
    expect(response.body).toBeNull();
  });

  it("sends all of a file longer than one read, and an empty one", async () => {
    const long = Buffer.alloc(200_000, "0123456789");
    writeFileSync(photo, long);
    const whole = await part({});
    expect(Buffer.from(await whole.arrayBuffer()).equals(long)).toBe(true);
    const some = await part({ Range: "bytes=65535-150001" });
    expect(
      Buffer.from(await some.arrayBuffer()).equals(
        long.subarray(65535, 150002),
      ),
    ).toBe(true);
    writeFileSync(photo, "");
    expect(await (await part({})).text()).toBe("");
  });

  /* What a player does at every skip. An error thrown outside the stream
   * fails the run. */
  it("stops when the player leaves in the middle", async () => {
    writeFileSync(photo, Buffer.alloc(5_000_000, 1));
    for (let time = 0; time < 100; time++) {
      const leave = new AbortController();
      const sent = (await part({ Range: "bytes=0-" })).body!.pipeTo(
        new WritableStream({
          write: () => new Promise((next) => setTimeout(next, 1)),
        }),
        { signal: leave.signal },
      );
      setTimeout(() => leave.abort(), time % 10);
      await expect(sent).rejects.toThrow(/abort/);
    }
    await new Promise((next) => setTimeout(next, 50));
  });
});
