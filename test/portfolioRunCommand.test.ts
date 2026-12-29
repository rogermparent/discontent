// @vitest-environment node
//
// The portfolio editor's `runCommand`, which Build and Deploy both go through.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { auth, redirectToLogin } from "./stub_auth.js";

const mocks = vi.hoisted(() => ({ execa: vi.fn() }));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("execa", () => ({ execa: mocks.execa }));

const { runCommand } =
  await import("../websites/portfolio/editor/src/app/(editor)/(settings)/export/runCommand");

beforeEach(() => {
  vi.unstubAllEnvs();
  mocks.execa.mockReset();
  auth.mockReset();
  redirectToLogin.mockReset();
  redirectToLogin.mockReturnValue("signed out");
});

describe("the portfolio's runCommand", () => {
  it("runs nothing for a signed-out caller", async () => {
    auth.mockResolvedValue(null);
    expect(await runCommand("deploy")).toBe("signed out");
    expect(mocks.execa).not.toHaveBeenCalled();
  });

  it("never deploys from a test server", async () => {
    vi.stubEnv("TEST_MODE", "true");
    auth.mockResolvedValue({ user: { email: "a@example.com" } });
    expect(await runCommand("deploy")).toMatch(/^Not deployed: .*test mode/);
    expect(mocks.execa).not.toHaveBeenCalled();
  });
});
