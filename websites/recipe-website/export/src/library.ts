import { cache } from "react";
import { readLibrary } from "recipe-website-common/controller/data/readLibrary";

/** This build's library, as of the build's start (`next.config.mjs`). */
export const buildLibrary = cache(() =>
  readLibrary({ asOf: Number(process.env.RECIPE_BUILD_AT) || Date.now() }),
);
