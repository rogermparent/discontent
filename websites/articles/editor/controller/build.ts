import { join } from "node:path";
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { articleContentConfig } from "articles-website-common/controller/articles";
import { siteEnv } from "articles-website-common/controller/site";
import { execa } from "execa";
import { remove } from "fs-extra";
import { exportFolder, privateFolder } from "./privateFolder";
import { readSettingsNow } from "./settings";

/** What this server knows that the public site's build must not be told. */
const KEPT_BACK = {
  SETTINGS_DIRECTORY: undefined,
  AUTH_SECRET: undefined,
  /* This server's own, which `next build --webpack` refuses to run beside. */
  TURBOPACK: undefined,
};

/**
 * Make the public site, in `export/out`. It is told where the articles are and
 * the site's details, and nothing of the private folder: not even its name.
 */
export async function buildSite(): Promise<{ ok: boolean; log: string }> {
  /* Refuses before anything is built when the private folder is misplaced. */
  privateFolder();
  const contentDirectory = getContentDirectory();
  await rebuildIndex({ config: articleContentConfig, contentDirectory });
  const cwd = exportFolder();
  /* A build keeps what the one before it read. */
  await remove(join(/*turbopackIgnore: true*/ cwd, ".next", "cache"));
  const { exitCode, all } = await execa("pnpm", ["run", "build"], {
    cwd,
    all: true,
    reject: false,
    env: {
      ...KEPT_BACK,
      ...siteEnv(await readSettingsNow()),
      NODE_ENV: "production",
      CONTENT_DIRECTORY: contentDirectory,
    },
  });
  return { ok: exitCode === 0, log: all };
}
