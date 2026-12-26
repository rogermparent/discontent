"use server";

import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import { revalidateDerivedState } from "@discontent/cms/content/next/revalidateDerived";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { pageContentConfig } from "@discontent/pages-collection/controller/pageContentConfig";
import { projectContentConfig } from "@discontent/projects-collection/controller/projectContentConfig";
import { ensureDir, ensureSymlink, remove } from "fs-extra";
import { resolve } from "path";
import { auth, redirectToLogin } from "@/auth";
import { readSettings } from "@/settings";
import { portfolioContentTypes } from "../../../../../controller/contentTypes";
import { exportBuildEnv } from "../../../../../controller/exportEnv";
import { runCommand } from "./runCommand";

/**
 * Build the static site.
 *
 * Three things happen here that the deleted `/build` route did not do:
 *
 * 1. **The index is rebuilt first.** The homepage *is* the index — it reads
 *    LMDB, not the JSON files — so a stale index does not merely mis-sort a
 *    list, it publishes a stale *homepage*. Rebuilding is cheap and derived
 *    state should never be the thing a publish depends on being fresh.
 * 2. **Uploads and images are symlinked into the export's `public/`.** Next
 *    stats everything under `public/`, and a *dangling* symlink there fails the
 *    build with a bare ENOENT naming neither the link nor its target — so these
 *    are ensured immediately before the build rather than left to setup.
 * 3. **The owner's settings are baked in.** The export app has no settings
 *    store; it reads `SITE_THEME`, `SITE_LAYOUT`, `ROOT_URL` and the
 *    `NEXT_PUBLIC_SITE_*` vars at build time (`exportBuildEnv`). Without this the published site would ignore
 *    everything set in the editor — which is exactly what made the posture a
 *    developer-only feature.
 */
export async function buildExport() {
  /*
   * Signed in before anything else: a server action is a public POST, and the
   * symlinks and the full reindex below are the owner's to start.
   * (`runCommand` checks again; by then they would already have run.)
   */
  if (!(await auth())) {
    return redirectToLogin("/export");
  }
  const contentDirectory = getContentDirectory();
  const exportDirectory = resolve("..", "export");

  /*
   * Made first where they are missing: a link to nothing is refused, and new
   * content has no uploads yet, nor any resized images.
   */
  for (const [folder, name] of [
    ["transformed-images", "image"],
    ["uploads", "uploads"],
  ]) {
    await ensureDir(resolve(contentDirectory, folder));
    await ensureSymlink(
      resolve(contentDirectory, folder),
      resolve(exportDirectory, "public", name),
    );
  }

  await rebuildIndex({ config: projectContentConfig, contentDirectory });
  await rebuildIndex({ config: pageContentConfig, contentDirectory });
  /*
   * The third of §11.4's three invalidation seats, which this one had simply
   * never had. It expired **nothing** when it was written — portfolio declared
   * no pagination index and no aggregate, so it expanded to the two item
   * catch-alls, which no entry carried. F29 is the day §11.2 gave it some:
   * `projects` declares `projectsByDate`, and this line started expiring that
   * index's tags without an edit here, because it reads the registry rather
   * than a hand-written list. That is the whole payoff of writing the seat
   * before the derived state existed — the adoption was a `paginationConfigs.ts`
   * and a line on the content config, with no seat left to remember.
   *
   * `portfolioContentTypes` rather than a hand-written pair because this
   * rebuilds every type the site owns, so "what it touched" and "what exists"
   * are the same list here — unlike the featured-recipe seat, where they are
   * not.
   */
  revalidateDerivedState(portfolioContentTypes);

  /*
   * The export app's own copy of the same reads. `next build` keeps its data
   * cache from one build to the next, and nothing expires it: without this a
   * tag page went on listing a project by the name and address it had two
   * builds ago, or one that is gone.
   */
  await remove(resolve(exportDirectory, ".next", "cache", "fetch-cache"));

  return runCommand("build", exportBuildEnv(await readSettings()));
}

/**
 * Publish the last finished build, live (`scripts/deploy-pages.mjs`). It takes
 * nothing from its caller: a server action is a public POST, and a command or
 * an environment named in one would be run on this machine. `runCommand`
 * checks who is asking.
 */
export async function deployExport() {
  return runCommand("deploy");
}
