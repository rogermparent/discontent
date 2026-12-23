# Publishing the static site (Cloudflare Pages)

> **Durable doc for the public recipe site**, `recipes.rogermparent.dev`: the
> static export (`websites/recipe-website/export`), published to Cloudflare
> Pages. It was on Netlify before December 2026. The editors' own deploys are
> in [deploy-pi.md](deploy-pi.md).

## Publishing

On the workstation, in the editor: **Settings › Export › Build**, then
**Deploy**. Deploy publishes the last finished build, live. Nothing publishes
by itself (28-D8).

Build is the way to build it: it rebuilds the indexes, links the photos and
uploads in, and bakes in the theme, the footer and the shared inventory.
Deploy is `pnpm run deploy` in `export/` (`pnpm deploy`, without `run`, is a
pnpm command of its own). `scripts/deploy-pages.mjs --check` looks a build
over and sends nothing.

- **Where it goes is written down**, in `~/.config/recipe-deploy/pages.env`
  (below; `PAGES_DEPLOY_CONFIG` names another file). Without that file, Deploy
  refuses. It never uses a `wrangler login` or a `CLOUDFLARE_*` variable of the
  machine's: wrangler runs with the file's token and an empty home folder.
- **Deploy asks Cloudflare first**, before it sends anything: the token must
  work for the account in the file and for no other, and the project must exist
  there. `node scripts/deploy-pages.mjs --account` does only that, and says
  which account and project it would use.
- **wrangler is pinned** in `export/package.json`; nothing is fetched to
  deploy.
- **Every deploy names its branch**, `main`, the project's production branch.
  The Netlify script had no `--prod`, so its Deploy button only ever made
  drafts and never changed the live site.

## Setting it up once

1. In the Cloudflare dashboard, open the domain. Its **Overview** page has the
   **Account ID**, near the bottom under API. Taking it from there makes sure
   the site goes to the account that holds the domain.
2. In the same account: **Manage account › Account API tokens › Create token**,
   a custom token with one permission, **Account › Cloudflare Pages › Edit**.
   An account token (not one from your profile) can only reach its own account.
3. On the workstation, `~/.config/recipe-deploy/pages.env`, mode 600:

   ```
   CLOUDFLARE_ACCOUNT_ID=…
   CLOUDFLARE_API_TOKEN=…
   CLOUDFLARE_PAGES_PROJECT=…
   ```

   The project's name becomes its address, `<name>.pages.dev`.

4. From `websites/recipe-website/export`, look, then make the project:

   ```
   node scripts/deploy-pages.mjs --account
   node scripts/deploy-pages.mjs --create
   ```

Build and Deploy, and look at the project's `pages.dev` address. Then attach
the domain, **in this order** (a CNAME alone answers 522):

1. In the Cloudflare dashboard: Workers & Pages, the project, **Custom
   domains**, add `recipes.rogermparent.dev`.
2. If the domain's DNS is at Cloudflare it offers to change the record. If
   not, set `recipes` at the DNS provider to a CNAME to the project's
   `pages.dev` address.

**To go back,** set the `recipes` record to what it was. To undo one bad
deploy, use the project's **Deployments** › an older one › **Rollback**.

## What Pages does differently

- **20,000 files a site** on the free plan, and 25 MiB a file. Deploy counts
  first and refuses, naming what is too large. A recipe comes to about 11
  files: five for the page (Next's `.html`, `.txt` and three prefetch files),
  five photo widths and the original.
- **So photos have five widths here,** not Next's eleven
  (`export/imageSizes.mjs`), and Build's last step (`scripts/trim-images.mjs`)
  leaves the editor's other widths and deleted recipes' photos out of `out/`.
  It only touches the build's copy, never the content's `transformed-images/`.
- **Clean URLs and the 404 page work as they are**: `/recipe/x` serves
  `recipe/x.html`, `/recipe/x.html` and `/recipes/` redirect to the clean
  address, and `404.html` answers the rest with a 404.
- **`public/_headers` is read by both hosts.** It also names the JSON data
  files, which have no extension. Never widen those rules to `/search/*`:
  Next's prefetch files under it must stay `text/plain`.
- **Cloudflare answers a video's range request with the whole file** (a 200).
  Safari may refuse to play an uploaded `.mp4` because of it. YouTube and
  Vimeo embeds are unaffected.

If the site outgrows 20,000 files, the next step is the photos on R2, or a
paid plan's 100,000.
