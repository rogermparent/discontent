# History, "Put back" and a backup for a small site

> **Durable doc**: `/history` in the portfolio editor and the resume builder:
> what it lists, what putting back writes, and where a backup may go. Built as
> idea 213.

A site's content folder keeps history only when it is a git repository of its
own. "Keep history" makes it one. From then on every save is a commit, and
`/history` lists them, newest first, as the site's own things: a project, a
page, a menu, the site details, a resume.

## Files

- `git/objects.ts`: files as earlier commits left them. The recipe page's
  history (`editor/controller/recipeHistory.ts`) reads through it too.
- `git/siteHistory.ts`: the list, one version, and putting it back.
- `git/keepHistory.ts`: starting a history, files changed by hand, the backup.
- `git/historyActions.ts`: the page's data and its buttons. A site binds them
  once with who is asking and what to draw again, and its `"use server"` file
  exports the endpoints, as with `createGenericActions`.
- `@discontent/component-library/components/History/`: the page. The before and
  after lines, the ticked parts and the times are shared with recipes.
- Each site's `controller/history.ts`: its kinds, and a person's names for
  their parts. A field with no part shows under "Other details", so a new
  field is never missed, but give it a part.

## What a row means

A row is one thing one save changed. "Put back" on it means **as it was before
this save**, so the row that says what was lost is the one that brings it back.
On a delete it reads "Bring it back". A save that added more than three things
is one row with the count. A save that changed nothing a person would see has
no row. It reads the newest 2,000 saves and shows 30 rows until asked for more.

## Putting back

- It is a new save through the site's own writes, never a git restore. The
  version you had stays in the list. If its file was edited by hand and never
  saved, that edit is saved first, as "Changes made outside the editor".
- Each part that differs has a tick. A thing that is gone comes back whole.
- The write carries the version the page compared with. If anything saved it
  since, nothing is written and the page offers to compare again.
- The address stays as it is now, through renames. A deleted thing comes back
  at the address it had.
- Pictures come back from the repository's own copy.

## Things kept outside a content type

- **Menus** are plain JSON files. `menus-collection/controller/write.ts` writes
  them under the write lock and commits, so the recipe editor's menu saves are
  commits too now.
- **The portfolio's site details** live in the settings folder. Each save
  leaves a copy at `site/details.json` in the content. Only the history page
  reads it; putting it back writes the settings. Anything secret must stay out
  of those settings, or out of the copy. Code that writes the settings without
  `writeSettings` calls `copySettings` after it; until then its change enters
  the history with the next save from the form.
- **`users/`** (who may sign in, password hashes and all) never goes in, for
  every site and whatever the folder's `.gitignore` says. Everything this code
  commits as a whole leaves it out by name, and the ignore lines are written
  again each time, since a folder that was a repository already never had them.
  Nothing is sent while any save holds it, one that has since deleted it
  included: a copy takes every save. It then has to be taken out of the
  history first (`git filter-repo --invert-paths --path users`).

## Files changed by hand

A save commits only the files it wrote. Files edited outside the editor are
counted on the page, with a button that commits them. "Back up now" commits
them first; the copy that goes by itself leaves them alone, since someone may
be in the middle of them.

## The backup

A second repository, the remote `discontent-backup`, that is only ever sent to.

- **The owner names the place**: a folder on another disk, or the address of an
  empty private repository. Nothing is set or sent until then. The form says
  that new saves follow every ten minutes while the editor runs
  (`startBackupWatch`, from each app's `instrumentation.ts`).
- **Private only, and proven.** Before every send it asks for the address as a
  stranger would, with none of this computer's keys. It sends only when the
  host answers "who are you?" (401). If a stranger may read it, or there is no
  way to tell (no answer, not found, 403, a proxy in the way), nothing is sent
  and the page says which.
- **The address that counts is where git really sends**: after its `insteadOf`
  rewriting, and for ssh the host that `ssh -G` names, since `git@github-me:`
  can be this computer's own name for github.com. A server reached only by ssh,
  with no web address to ask, is refused; use its disk as a folder instead.
- **Never with force.** A place that holds other saves refuses, and the page
  says so.
- **A folder's parent must exist**, so a disk that isn't connected is never
  made up on this one. A folder on the site's own disk works, with a warning.
- A failed send is shown on the page and tried again at the next turn.

To get a site back from its copy, clone the copy as the content folder, run
"Reload Database" (resumes) or an export build (portfolio), and make a sign-in
user again. For the portfolio, the site details are in `site/details.json`: put
that file in the settings folder as `settings.json`.

## Not done

- A record type that has changed shape (`ContentTypeConfig.schema`): a deleted record comes back through the engine and is upgraded, but
  parts put back into a living record are taken as they were stored.
- Groups and plans of recipes have no such page.
