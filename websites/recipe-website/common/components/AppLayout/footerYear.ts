/**
 * The year in the footer's "© <year>" (55b). The full-page visual baselines
 * don't mask it, so under `TEST_MODE` (the Playwright servers: `dev:test`,
 * `start:test`) it is pinned to the year the baselines were drawn, and New
 * Year's Day can't move a screenshot. Read at call time, like the editor
 * role: a production build never sets `TEST_MODE`, so readers always get the
 * real year.
 */
export const BASELINE_YEAR = 2026;

export function footerYear(now: Date = new Date()): number {
  return process.env.TEST_MODE ? BASELINE_YEAR : now.getFullYear();
}
