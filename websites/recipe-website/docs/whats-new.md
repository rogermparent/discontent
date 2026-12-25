# What's new, after an update

> **Durable doc**: how the app tells what changed, where the lines come from,
> and when it keeps quiet.

After an update the editor tells its owner what is new on that device: two
plain lines under the masthead, some with "Show me", the rest behind "N more".
**Got it** ends it. **Settings › What's new**, under the build, has the newest
40 at any time. The public site does the same for its readers, with only the
lines marked for them.

## Where the lines come from

Nobody has to write one. When an app is built, `common/whatsNew/readNews.mjs`
reads main's merged pull requests and `whats-new/`, and the app's
`next.config.mjs` bakes the list in (`NEXT_PUBLIC_WHATS_NEW`).

- **The title** of a pull request that touched `common/`, the editor's or the
  export's code, or an engine package, less a phase number in front of it.
- **A file in `whats-new/`** in its place, or in place of nothing. Its README
  says how to write one.
- No line, or an odd one, never fails a build.
- **A build with no git history** knows only the files. `deploy:pi` reads the
  list on the workstation and hands it to the Pi's image
  (`RECIPE_EDITOR_WHATS_NEW`). CI's builds have the files alone.

## What a device remembers

Which changes it was told, by id (`pr-157`, or the file's name): `news-seen` in
the app's stored state. No date and no version, so skipped updates add up to
one list, a change merged late is in it, and a version put back tells nothing
twice.

- A device new to the app is told nothing. One that had the app before this was
  added (a service worker was running) is told the newest five.
- The count is the device's, not the person's: signing out keeps it. A guest in
  the editor is told nothing, but the count is kept.
- Where storage is blocked nothing is told, rather than the same list each time.

## When it keeps quiet

It waits, unread, and comes on a later page. It never appears in a page that is
already open.

- Anywhere but the pages for looking around: home, the recipe, plan, tag,
  drink, holiday, featured and Saved lists, and the year pages (`isBrowsing`).
  So never on a recipe, a plan, the shopping list, search or a form.
- While a dish is on the go in the cook view, a plan's "Eat at" was started in
  the last 12 hours, or a round is being poured.
- While any timer is there, running, paused or done. One started under the
  notice sends it away.
- While "New version" or "Saved copy" is on screen: one thing at a time. After
  that Reload, its changes are in this list.
