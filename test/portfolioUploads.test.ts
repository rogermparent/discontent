// @vitest-environment node
//
// The portfolio editor's uploads routes name each file's type and stop a
// browser guessing another, as the recipe editor's do.

import {
  ensureSymlink,
  mkdtemp,
  outputFile,
  outputJson,
  pathExists,
  rm,
} from "fs-extra";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { uploadHeaders } from "@discontent/cms/fs/uploadHeaders";
import { auth } from "./stub_auth.js";
import { leaveOutDrafts } from "../websites/portfolio/export/scripts/leave-out-drafts.mjs";
import { GET as getUpload } from "../websites/portfolio/editor/src/app/uploads/[filename]/route";
import { GET as getProjectUpload } from "../websites/portfolio/editor/src/app/uploads/project/[slug]/uploads/[filename]/route";

let contentDirectory: string;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "portfolio-uploads-"));
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(contentDirectory, { recursive: true, force: true });
});

const asking = (headers: Record<string, string> = {}) =>
  new Request("http://editor.example/uploads", { headers }) as never;
const request = asking();

describe("uploadHeaders", () => {
  it("leaves a photo, a video and a PDF as they are", () => {
    for (const [name, type] of [
      ["a.PNG", "image/png"],
      ["a.b.mp4", "video/mp4"],
      ["cv.pdf", "application/pdf"],
    ]) {
      expect(uploadHeaders(name)).toEqual({
        "content-type": type,
        "x-content-type-options": "nosniff",
      });
    }
  });

  it("sandboxes a drawing and a file it has no type for", () => {
    expect(uploadHeaders("a.svg")["content-security-policy"]).toContain(
      "sandbox",
    );
    const unknown = uploadHeaders("a.html");
    expect(unknown["content-type"]).toBeUndefined();
    expect(unknown["content-security-policy"]).toContain("sandbox");
  });
});

describe("the portfolio's uploads routes", () => {
  it("serves an upload with its headers", async () => {
    await outputFile(join(contentDirectory, "uploads/me.jpg"), "photo");
    const response = await getUpload(request, {
      params: Promise.resolve({ filename: "me.jpg" }),
    });
    expect(await response.text()).toBe("photo");
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("serves a project's drawing sandboxed", async () => {
    await outputFile(
      join(contentDirectory, "uploads/project/site/uploads/logo.svg"),
      "<svg/>",
    );
    const response = await getProjectUpload(request, {
      params: Promise.resolve({ slug: "site", filename: "logo.svg" }),
    });
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
    expect(response.headers.get("content-security-policy")).toContain(
      "sandbox",
    );
  });

  it("shows a draft's picture to its editor alone", async () => {
    await outputFile(
      join(contentDirectory, "uploads/project/site/uploads/cover.jpg"),
      "photo",
    );
    const save = (draft?: boolean) =>
      outputJson(join(contentDirectory, "projects/data/site/project.json"), {
        name: "Site",
        date: 1,
        content: "",
        draft,
      });
    const get = () =>
      getProjectUpload(request, {
        params: Promise.resolve({ slug: "site", filename: "cover.jpg" }),
      });

    vi.mocked(auth).mockResolvedValue(null as never);
    await save(true);
    await expect(get()).rejects.toThrow();
    vi.mocked(auth).mockResolvedValue({ user: { email: "a@b.c" } } as never);
    expect((await get()).status).toBe(200);
    vi.mocked(auth).mockResolvedValue(null as never);
    await save();
    expect((await get()).status).toBe(200);
  });

  it("sends a video player the part it asks for", async () => {
    await outputFile(join(contentDirectory, "uploads/tour.mp4"), "0123456789");
    await outputFile(
      join(contentDirectory, "uploads/project/site/uploads/demo.mp4"),
      "0123456789",
    );
    for (const response of [
      await getUpload(asking({ Range: "bytes=4-6" }), {
        params: Promise.resolve({ filename: "tour.mp4" }),
      }),
      await getProjectUpload(asking({ Range: "bytes=4-6" }), {
        params: Promise.resolve({ slug: "site", filename: "demo.mp4" }),
      }),
    ]) {
      expect(response.status).toBe(206);
      expect(response.headers.get("content-range")).toBe("bytes 4-6/10");
      expect(response.headers.get("content-type")).toBe("video/mp4");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(await response.text()).toBe("456");
    }
  });
});

describe("the public site's uploads", () => {
  const out = (...path: string[]) => join(contentDirectory, "out", ...path);
  const cover = (slug: string) =>
    out("uploads/project", slug, "uploads/cover.jpg");

  it("are those of the projects it has a page for", async () => {
    await outputFile(out("uploads/me.jpg"), "photo");
    expect(leaveOutDrafts(out())).toEqual([]);
    for (const slug of ["site", "café", "quiet"]) {
      await outputFile(cover(slug), "photo");
    }
    await outputFile(out("project/site.html"), "page");
    await outputFile(out(`project/${encodeURIComponent("café")}.html`), "page");

    expect(leaveOutDrafts(out())).toEqual(["quiet"]);
    expect(await pathExists(out("uploads/project/quiet"))).toBe(false);
    for (const kept of [cover("site"), cover("café"), out("uploads/me.jpg")]) {
      expect(await pathExists(kept)).toBe(true);
    }
  });

  it("are never taken out of the content itself", async () => {
    const real = join(contentDirectory, "uploads/project/quiet/a.jpg");
    await outputFile(real, "photo");
    await ensureSymlink(join(contentDirectory, "uploads"), out("uploads"));
    expect(() => leaveOutDrafts(out())).toThrow("is a link");
    expect(await pathExists(real)).toBe(true);
  });
});
