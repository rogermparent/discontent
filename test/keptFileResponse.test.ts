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
