# What's new, a line a change

After an update the app tells what changed, in a line each
([`docs/whats-new.md`](../docs/whats-new.md)).

**You usually do nothing.** A merged pull request that changed the app is told
in its title's own words, so write the title for the person using the app.
Titles that start "Tests:", "CI:", "Docs:" and the like are not told.

**To say it better**, add `whats-new/<any-name>.txt` to the pull request:

```
On a shopping list, tap anywhere on a line to tick it.
/shopping
public
```

1. What is told: one plain sentence, 140 characters or fewer, about what a
   person can do now, not how it was built.
2. If there is a page to show, its address. It becomes "Show me".
3. `public`, if readers of the public site see the change too. They are told
   only the lines that say so, never a title. Its page must be there as well.

**For nothing to tell**, the file holds only `-`.

- One file a change. Several files in one pull request are several lines.
- `pr-<number>.txt` is the line of a pull request merged already.
- A device remembers the file's name: change the words freely, but a renamed
  file is told again.
- This repository and the public site can be read by anyone: no private detail.
