# A change keeps trying to reach the other editor

Two editors share one collection: the workstation and a mirror. A save on
either is a commit, and the workstation's sync takes it across
(`agent-epic-28.md`, D1–D4). This page is what happens when it can't get there.

**Before:** a sync that couldn't reach the other side was not tried again. The
change waited for the next save, or for an editor to restart. A computer waking
from sleep is neither, so it could wait for days.

**Now:** each side asks again until the other has it: after 15 and 30 seconds,
1, 2, 5 and 10 minutes, then every 15 minutes with no last try. A save in the
meantime tries at once. So does waking from sleep.

## Who asks

- **The workstation**, for each mirror: `instance/start.ts` holds a schedule by
  remote (`instance/syncRetry.ts`), fed by how every sync of its own ended,
  whatever asked for it.
- **The mirror**, for its workstation: the same schedule around its ping. It
  counts as arrived only on an answer of `synced` or `nothing`.

| How it ended                   | Asked again                                   |
| ------------------------------ | --------------------------------------------- |
| `synced`, `nothing`            | no                                            |
| `unreachable`, `raced`, `busy` | after growing waits                           |
| `error`                        | after growing waits                           |
| `mirror_dirty`, `blocked`      | every 15 minutes: a person may end it unseen  |
| `conflict`                     | no: a person settles it, and that commit asks |
| set up wrongly (no branch, …)  | no                                            |

A wake is told by a gap in the clock (`watchForWake`). It starts the waits from
the shortest again, since a network needs a few seconds after a sleep and a
timer made before it does not count the night.

## What it must never do

**Settle two changes by dropping one.** The sync merges as git does, line by
line in the recipe's file. Two changes that lie apart there are both kept. Two
to the same part, or to parts next to each other, or a delete against a change,
stop it: both editors then keep their own until a person chooses on `/git`.

**Say "synced" of something that isn't.** Three ways it could, closed here:

- simple-git takes a git that failed _without a word_ for one that worked. A
  link that breaks mid-push can end git just so. The sync's own fetch and push
  (`networkGit`) go by the exit status.
- The sync sends the commit it counted, by its hash, and reports that one. It
  used to report HEAD as it stood afterwards, and the watcher then ignored a
  change saved in that moment as the sync's own.
- A mirror never fetches, so its page counted from an old
  `origin/<branch>`. It now moves that ref to what its workstation is known to
  hold: the commit it had when it asked, once the answer is "arrived", and
  whatever was pushed to it (`sync/waiting.ts`).

## What a person sees

`/git` opens on "2 changes here are waiting for …", when the oldest was saved,
and when it is tried next; the history marks each "Here, not sent yet".

Asking again is not news: it adds nothing to "failures in a row", leaves no row
on `/jobs` and one line in the log. A person is told after three failures that
something new asked for, as before, or once when a change has waited a day
(`WAITING_TOO_LONG_MS`).

## Trying it

`playwright/tests/two-editors.spec.ts` runs two production servers with a
repository each and cuts the links between them
(`playwright/support/twoEditors.ts`): down and back, broken mid-push, a process
held as a sleep holds it, a restart in an outage, and changes on both sides.

Not covered there: ssh (git goes over `git daemon`), so neither the look at the
mirror's files nor ssh's own timeouts; and a real suspend.
