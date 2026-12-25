// @vitest-environment node
//
// The portfolio editor's Export page Build (`exportAction.ts`): a server
// action is a public POST, so it checks the session before the symlinks and
// the full reindex, as the recipe editor's does (`exportAction.test.ts`).
// Deploy leaves that check to `runCommand`, which every command goes through.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auth, redirectToLogin } from "./stub_auth.js";

const mocks = vi.hoisted(() => ({
  rebuildIndex: vi.fn(async () => {}),
  ensureDir: vi.fn(async () => {}),
  ensureSymlink: vi.fn(async () => {}),
  remove: vi.fn(async (_path: string) => {}),
  readSettings: vi.fn(async () => ({
    siteAddress: "https://folio.example.com",
    intro: "Hello, I'm [me](/about).",
  })),
  runCommand: vi.fn(async () => "started"),
}));

vi.mock("fs-extra", () => ({
  ensureDir: mocks.ensureDir,
  ensureSymlink: mocks.ensureSymlink,
  remove: mocks.remove,
}));
vi.mock("../websites/portfolio/editor/src/settings/index", () => ({
  readSettings: mocks.readSettings,
}));
vi.mock("@discontent/cms/content/rebuildIndex", () => ({
  rebuildIndex: mocks.rebuildIndex,
}));
vi.mock(
  "../websites/portfolio/editor/src/app/(editor)/(settings)/export/runCommand",
  () => ({ runCommand: mocks.runCommand }),
);
vi.mock("../websites/portfolio/editor/controller/contentTypes", () => ({
  portfolioContentTypes: [],
}));
vi.mock(
  "@discontent/projects-collection/controller/projectContentConfig",
  () => ({ projectContentConfig: {} }),
);
vi.mock("@discontent/pages-collection/controller/pageContentConfig", () => ({
  pageContentConfig: {},
}));

const { buildExport, deployExport } =
  await import("../websites/portfolio/editor/src/app/(editor)/(settings)/export/exportAction");

beforeEach(() => {
  auth.mockReset();
  redirectToLogin.mockReset();
  redirectToLogin.mockReturnValue("signed out");
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("the portfolio's buildExport", () => {
  it("does nothing for a signed-out caller", async () => {
    auth.mockResolvedValue(null);
    expect(await buildExport()).toBe("signed out");
    expect(redirectToLogin).toHaveBeenCalledWith("/export");
    expect(mocks.ensureSymlink).not.toHaveBeenCalled();
    expect(mocks.rebuildIndex).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.runCommand).not.toHaveBeenCalled();
  });

  it("drops the export's cached reads before it builds", async () => {
    auth.mockResolvedValue({ user: {} });
    expect(await buildExport()).toBe("started");
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    expect(mocks.remove.mock.calls[0][0]).toMatch(
      /export\/\.next\/cache\/fetch-cache$/,
    );
    expect(mocks.remove.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.runCommand.mock.invocationCallOrder[0],
    );
  });

  it("makes the linked folders first, and builds with the settings", async () => {
    auth.mockResolvedValue({ user: { email: "a@example.com" } });
    expect(await buildExport()).toBe("started");
    const made = mocks.ensureDir.mock.calls.map(([folder]) => folder);
    const linked = mocks.ensureSymlink.mock.calls.map(([folder]) => folder);
    expect(made).toHaveLength(2);
    expect(linked).toEqual(made);
    expect(mocks.runCommand).toHaveBeenCalledWith("build", {
      ROOT_URL: "https://folio.example.com",
      SITE_INTRO: "Hello, I'm [me](/about).",
    });
  });
});

describe("the portfolio's deployExport", () => {
  it("runs the deploy script and nothing its caller names", async () => {
    const send = deployExport as (...args: unknown[]) => Promise<unknown>;
    expect(await send("rm", { PATH: "/tmp" })).toBe("started");
    expect(mocks.runCommand).toHaveBeenCalledWith("deploy");
  });
});
