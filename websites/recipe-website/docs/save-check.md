# The save check

Does saving a recipe work in the build an update is about to install? Both
updates ask by themselves, after building and before switching:

- `pnpm workstation update` tries the new build. Unless it passes, the last build
  is put back and the editor started on it.
- `pnpm deploy:pi` tries the new image on the Pi. Unless it passes, nothing is
  switched and the Pi goes on running what it ran.

A check that could not run is not a pass: the update stops the same way, and
says that it could not run rather than that saving is broken. `SAVE_CHECK=off`
before either command updates without the check, and says so.

To ask at any other time, from the checkout the workstation's editor runs from:

```
pnpm workstation save-check      # the workstation's build
pnpm deploy:pi --save-check      # the image the Pi runs, on the Pi
```

Each says `Saving a recipe works in this build.` and exits 0, names the step
that failed and exits 1, or says it could not run and exits 2. The editors stay up, and nobody's password is needed.

## What it does

`editor/scripts/save-check.mjs` copies up to four recipes, the ones that between
them use the most fields, and the build to a temporary folder. It adds a recipe
of its own that fills in every field. It starts that build there, on a spare
port that only the same machine can reach, with a sign-in made for the copy.
Then, for each recipe:

1. it opens the edit page and saves a new description;
2. the file must have it, every other field must be as it was, and the copy's
   git history must have one commit for it;
3. the app's own record, the recipe's page and the edit page must show it.

Then it stops that server and removes the folder.

## What keeps it off the real things

- It takes no folder to write to. Everything goes through one door
  (`saveCheck.mjs`, `makeCopy`), which refuses a folder without the id this run
  wrote there, and a path that leads out of it.
- `--recipes` is only read.
- The server is told only the copy's folders. It gets a home of its own, no
  `.env` file and nothing from the shell but `PATH`, the locale and the role, so
  it knows no real sign-in, mirror, model or key.
- The build is copied because `next start` writes the pages it draws into
  `.next`: beside the running editor, that editor would serve the copy's pages.
- Before it signs in, the server must show the recipe that only the copy has.
- On the Pi it is a container of its own with no network and the recipes mounted
  read-only.
- It prints no recipe's name, no password and no key. On a failure it adds the
  copy's server's last lines, which can name a recipe.

## When it fails

- `starting the build`: a library is missing or was made for another machine.
  Install and build again.
- `signing in`, `saving` or `reading … back`: saving is broken in this build.
  The update has kept the last one; revert or fix the change, then update again.
- `NOT RUN`: the check's own trouble, such as a full temporary folder or no
  recipes to copy. Nothing is known about the build. Fix that and update again.
- `the save also changed: …`: the edit page loses those fields. Treat it as
  broken saving: every save by hand would lose them too.
- `node scripts/save-check.mjs --keep`, in the editor's folder, leaves the copy
  to look at.
- `Cannot find module` from the Pi: its image is from before this check.

## What it can't tell

- **It presses no button.** There is no browser on the Pi, so it sends what the
  edit page's form holds the way the page's Save does (React's own encoding, the
  action's id from the build). The Playwright suite presses the button, on a
  build of the same code, before a merge.
- **Your own sign-in, settings and folders.** A wrong permission on the real
  recipes, a full disk there or a broken mirror would not show.
- New photos, imports, plans and the shopping list.

CI runs it on the production build of every change to the recipe site
(`playwright.yml`, "Recipe build"), so a new Next that breaks the check is
found there and not by an update.
