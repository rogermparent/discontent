# @discontent/publish

What the sites share to publish a static export.

- **`pagesDeploy.mjs`** deploys a built `out/` to Cloudflare Pages. A site's
  `export/scripts/deploy-pages.mjs` calls `runDeployScript` and says who it is:
  its folder, where its deploy settings are, which guide explains them, and any
  site it must never publish over. `--check`, `--account`, `--create` and
  `--login` are described at the top of the file. Wrangler is the export's own
  pinned dependency, not this package's.
- **`siteSize.mjs`** counts a built site's files against what Pages takes, and
  says from 80% that it is nearly full.
- **`forgetLastBuild.mjs`** is the first step of every site's `build` script.
  It drops what `next build` kept of the last build's content, which would
  otherwise go into the new one.
- **`siteAddress.ts`** reads the public address a build bakes in as `ROOT_URL`,
  and refuses one that only this machine or network can open.

The guides: the [recipe site's](../../websites/recipe-website/docs/deploy-export.md)
and the [portfolio's](../../websites/portfolio/docs/deploy.md).

A new site needs settings of its own: a `configName` and a `configEnv` that no
other site uses, and the sites it shares a machine with in `others`.
