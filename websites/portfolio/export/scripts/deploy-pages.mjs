/*
 * `pnpm run deploy`: publishes the built `out/` to Cloudflare Pages, live.
 * The editor's Export page runs this for its Deploy button. The work, and
 * what `--check`, `--account`, `--create` and `--login` do, is in
 * `packages/publish/pagesDeploy.mjs`, which every site's deploy shares.
 *
 * The settings have a folder and a variable of their own, and the recipe
 * site's project is refused, so this can never publish over that site.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runDeployScript } from "@discontent/publish/pagesDeploy.mjs";

await runDeployScript(import.meta.url, {
  root: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  configName: "portfolio-deploy",
  configEnv: "PORTFOLIO_DEPLOY_CONFIG",
  doc: "websites/portfolio/docs/deploy.md",
  noAddress: "they don't say where the site is",
  others: [{ configName: "recipe-deploy", configEnv: "PAGES_DEPLOY_CONFIG" }],
});
