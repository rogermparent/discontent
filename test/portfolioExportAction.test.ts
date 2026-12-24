// @vitest-environment node
//
// The portfolio editor's Export page Build (`exportAction.ts`): a server
// action is a public POST, so it checks the session before the symlinks and
// the full reindex, as the recipe editor's does (`exportAction.test.ts`).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { auth, redirectToLogin } from "./stub_auth.js";

const mocks = vi.hoisted(() => ({
  rebuildIndex: vi.fn(async () => {}),
  ensureSymlink: vi.fn(async () => {}),
  runCommand: vi.fn(async () => "started"),
}));

vi.mock("fs-extra", () => ({ ensureSymlink: mocks.ensureSymlink }));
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

const { buildExport } =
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
    expect(mocks.runCommand).not.toHaveBeenCalled();
  });
});
