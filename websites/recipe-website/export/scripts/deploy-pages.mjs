/*
 * `pnpm run deploy`: publishes the built `out/` to Cloudflare Pages, live.
 * The editor's Export page runs this for its Deploy button. The work, and
 * what `--check`, `--account`, `--create` and `--login` do, is in
 * `packages/publish/pagesDeploy.mjs`, which every site's deploy shares.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runDeployScript } from "@discontent/publish/pagesDeploy.mjs";

await runDeployScript(import.meta.url, {
  root: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  configName: "recipe-deploy",
  configEnv: "PAGES_DEPLOY_CONFIG",
  doc: "docs/deploy-export.md",
  noAddress: "a shared link shows no photo",
});
