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
pnpm command of its own). The deploy itself is
[`packages/publish`](../../../packages/publish), shared with the portfolio;
`export/scripts/deploy-pages.mjs` says which site this is. `scripts/deploy-pages.mjs --check` looks a build
over and sends nothing.

- **Where it goes is written down**, in `~/.config/recipe-deploy/pages.env`
  (`PAGES_DEPLOY_CONFIG` names another file): the account and the project.
  Without that file, Deploy refuses.
- **The credential is this site's own**: a sign-in kept beside that file, in
  `cloudflare-login/`, or a `CLOUDFLARE_API_TOKEN` in it. The machine's usual
  `wrangler login` and its `CLOUDFLARE_*` variables are neither used nor
  changed: wrangler runs with that folder (with a token, an empty one) as its
  home, and with the system keyring off, which every home would share.
- **Deploy asks Cloudflare first**, before it sends anything: the credential
  must work for the account in the file, and the project must exist there. A
  token that reaches any other account is refused; a sign-in may reach more,
  and wrangler is held to the one in the file.
  `node scripts/deploy-pages.mjs --account` does only that, and says which
  account and project it would use.
- **wrangler is pinned** in `export/package.json`; nothing is fetched to
  deploy.
- **Every deploy names its branch**, `main`, the project's production branch.
  The Netlify script had no `--prod`, so its Deploy button only ever made
  drafts and never changed the live site.

## The site's address

**Settings › Export › Site address** is where visitors open the site,
`https://` and the name alone. Build bakes it into every page (`ROOT_URL`);
`common/config/siteAddress.ts` is the one place that reads it (the rules are
`packages/publish/siteAddress.ts`). It is what puts
these in the pages:

- the picture, address and canonical link of a shared page
  (`common/controller/data/readShareMetadata.ts`): the item's photo as a
  1200×630 JPEG made at Build (`next-static-image`'s `shareImage.ts`, one more
  file a photo), else the site's icon;
- whole photo and video addresses in a recipe's data for search engines;
- `/sitemap.xml`, and its line in `/robots.txt`.

Without it, Build works and leaves these out. An address only this machine or
network can open is refused three times: by the setting, by the build, and by
Deploy, which looks for `localhost` in the pages and prints the address it
found. **When the site moves** (a `pages.dev` address first, then the domain),
change the setting, then Build and Deploy again: the pictures are asked for at
the address in the pages, so it must be one that answers.

Chat apps keep a link's preview for days. One shared before the change shows
the old one until the app forgets it.

**The installed editor reads this address too** (72a,
[agent-epic-72.md](agent-epic-72.md)): with the editor out of reach it takes
`/library/all`, the search documents and the photos from here when they are
newer than its own. So a recipe added since the last publish shows away from
home only from the device's own copy. `_headers` allows those paths to be read
from another address.

## Setting it up once

From `websites/recipe-website/export`, sign in, then make the project:

```
node scripts/deploy-pages.mjs --login rogermparent.dev <project>
node scripts/deploy-pages.mjs --create
```

`--login` prints an address. Open it in a private window on the same machine
and sign in to the account that holds the domain. It then finds the account that holds the domain, writes `pages.env`, and
says which account it is. A sign-in that can't see the domain is signed out
again and nothing is kept. The project's name becomes its address,
`<project>.pages.dev`.

**With a token instead** (a machine nobody signs in on): in the domain's
account, **Manage account › Account API tokens › Create token**, a custom token
with one permission, **Account › Cloudflare Pages › Edit**. Write `pages.env`
by hand, mode 600, with `CLOUDFLARE_ACCOUNT_ID` (on the domain's **Overview**
page, near the bottom), `CLOUDFLARE_PAGES_PROJECT` and `CLOUDFLARE_API_TOKEN`.

Set the site address to the project's `pages.dev` address, Build and Deploy,
and look at it there. Then attach
the domain, **in this order** (a CNAME alone answers 522):

1. In the Cloudflare dashboard: Workers & Pages, the project, **Custom
   domains**, add `recipes.rogermparent.dev`.
2. If the domain's DNS is at Cloudflare it offers to change the record. If
   not, set `recipes` at the DNS provider to a CNAME to the project's
   `pages.dev` address.

Once the domain answers, make it the site address, and Build and Deploy again.

**To go back,** set the `recipes` record to what it was. To undo one bad
deploy, use the project's **Deployments** › an older one › **Rollback**.

## What Pages does differently

- **20,000 files a site** on the free plan, and 25 MiB a file. Deploy counts
  first and refuses, naming what is too large. See [Files](#files).
- **Clean URLs and the 404 page work as they are**: `/recipe/x` serves
  `recipe/x.html`, `/recipe/x.html` and `/recipes/` redirect to the clean
  address, and `404.html` answers the rest with a 404.
- **`public/_headers` is read by both hosts.** It also names the JSON data
  files, which have no extension. Never widen those rules to `/search/*`:
  Next's prefetch files under it must stay `text/plain`.
- **Cloudflare answers a video's range request with the whole file** (a 200).
  Safari may refuse to play an uploaded `.mp4` because of it. YouTube and
  Vimeo embeds are unaffected.

## Files

A recipe comes to about 8 files: three for its page (Next's `.html`, `.txt` and
the one fetched ahead for a link on screen), four widths of its photo, and the
shared link's picture. Lists, tags and plans add about one more for each.

**Settings › Export says how many the last Build has**, and about how many more
recipes fit. From 16,000 it is a warning; the logs of Build and Deploy say it
too (`packages/publish/siteSize.mjs`).

Build's last step, `scripts/finish-build.mjs`, is what keeps it to 8. It only
touches the build's copy, never the content:

- **Photos have five widths here**, not Next's eleven (`export/imageSizes.mjs`),
  and the widest, 1920, only when the photo is wider than 1200. A photo is never
  enlarged, so of any other it would be the same picture again
  (`everyPhotoWidth` in `packages/next-static-image`). An address made in the
  browser can't know a photo's width, so it stops at 1200, and `/library/about`
  tells the installed editor the widths every photo has.
- **`trim-images.mjs`** leaves out the editor's other widths, deleted recipes'
  photos, and each photo as it was added, which pages never show. One that a
  recipe's text names stays, and so does every video.
- **`share-prefetch.mjs`**: for a link on screen Next asks for three small files
  beside its page, and two of them are the same for a whole route. It keeps one
  of each, and a rule in `_redirects` answers every page's address with it.
  Without them a link would load only once it is pressed.

**CI builds the site at full size**: `scripts/check-size.mjs`, 1,500 made-up
recipes (`editor/scripts/make-large-site.ts`) held to limits on files, what a
page weighs and what the first search downloads.

**An update of Next can change the shape of its files.** `share-prefetch.mjs`
then leaves them as they are: the site works, with two more files a page, and
the check above fails. `playwright/export/prefetch.spec.ts` tests in a browser
that links still load ahead.

What is left to cut costs a visitor something:

- the 1920 width altogether: a large photo is a little softer on a big screen;
- the file fetched ahead, answered with the page's `.txt`, which holds the same
  and the layout: one file fewer a page, for about 4 KB more a link on screen;
- the photos on R2, or a paid plan's 100,000 files.
