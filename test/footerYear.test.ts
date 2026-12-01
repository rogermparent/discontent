import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BASELINE_YEAR,
  footerYear,
} from "../websites/recipe-website/common/components/AppLayout/footerYear";

describe("footerYear (55b)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is the real year outside TEST_MODE", () => {
    vi.stubEnv("TEST_MODE", "");
    expect(footerYear(new Date(2027, 0, 1))).toBe(2027);
  });

  it("is pinned to the baselines' year under TEST_MODE", () => {
    vi.stubEnv("TEST_MODE", "true");
    expect(footerYear(new Date(2027, 0, 1))).toBe(BASELINE_YEAR);
    expect(footerYear(new Date(2026, 11, 31))).toBe(BASELINE_YEAR);
  });
});
