# Publishing the portfolio (Cloudflare Pages)

In the editor: **Settings › Export › Build**, then **Deploy**. Deploy publishes
the last finished build, live. Nothing publishes by itself.

Deploy is `pnpm run deploy` in `websites/portfolio/export` (`pnpm deploy`,
without `run`, is a pnpm command of its own). It is
[`packages/publish`](../../../packages/publish), shared with the recipe site,
whose [guide](../../recipe-website/docs/deploy-export.md) has the reasons behind
each check. To look a build over and send nothing:

```
node scripts/deploy-pages.mjs --check
```

## It has its own settings

- **Where it goes** is in `~/.config/portfolio-deploy/pages.env`: the account
  and the project (`PORTFOLIO_DEPLOY_CONFIG` names another file). Without that
  file, Deploy refuses.
- **The sign-in is this site's own**, kept beside that file. The recipe site's
  is neither used nor changed, and nor is the machine's own `wrangler login`.
- **The recipe site's project is refused**, by name, when signing in and again
  at every deploy: publishing there would put the portfolio in its place.

## Setting it up once

From `websites/portfolio/export`, on the machine that runs the editor:

```
node scripts/deploy-pages.mjs --login <domain> <project>
node scripts/deploy-pages.mjs --create
```

`<domain>` is one the Cloudflare account already holds; it is only used to find
the account. `<project>` is a new name, and becomes the first address,
`<project>.pages.dev` (Cloudflare may add to a name that is taken;
`--account` shows the address). `--login` prints an address to open in a
browser on the same machine. It checks the account before it writes anything
down.

Then, in the editor:

1. **Settings › Export › Site address**: `https://<project>.pages.dev`. Save.
2. **Build**, then **Deploy**, and look at the site there.

## Moving the domain

Do this once the `pages.dev` address looks right, **in this order** (a DNS
record alone answers with an error page):

1. Write down the domain's current DNS records. They are the way back.
2. In the Cloudflare dashboard: Workers & Pages, the project, **Custom
   domains**, add the domain. If its DNS is at Cloudflare, it offers to change
   the record. A bare domain (no `www`) has to have its DNS at Cloudflare.
3. When the domain answers, make it the **Site address**, then Build and Deploy
   again, so the pages name the address people see.

**To go back,** set the DNS records to what they were. To undo one bad deploy,
use the project's **Deployments** › an older one › **Rollback**.

## The site's address

Build bakes the site address into every page (`ROOT_URL`), as the page's
canonical link. Without one, Build works and leaves the link out. An address
that only this machine or network can open is refused by the setting, by the
build and by Deploy.
