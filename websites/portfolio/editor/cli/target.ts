import path from "node:path";
import {
  appVariable,
  fromCaller,
  given,
  resolveTarget,
  type TargetOverrides,
} from "@discontent/content-tools/target";
import type { PortfolioTarget } from "../controller/curation/portfolio";

/** `websites/portfolio/editor`. */
const APP_DIRECTORY = path.resolve(__dirname, "..");

/**
 * The site's details live outside the content folder. A content folder named
 * by hand is some other copy of the site, so its details are not the app's
 * own either: they have to be named too, or the site tools refuse.
 */
export function portfolioTarget(
  overrides: TargetOverrides = {},
  env: Record<string, string | undefined> = process.env,
  appDirectory = APP_DIRECTORY,
): PortfolioTarget {
  const { named, ...target } = resolveTarget(overrides, {
    appDirectory,
    prefix: "PORTFOLIO",
    env,
  });
  const settings = given(env.PORTFOLIO_SETTINGS_DIRECTORY);
  return {
    ...target,
    settingsDirectory: settings
      ? fromCaller(settings, env)
      : named
        ? undefined
        : path.resolve(
            appDirectory,
            appVariable(appDirectory, "SETTINGS_DIRECTORY") ?? "settings",
          ),
  };
}
