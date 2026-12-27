# Todo

A todo app that remembers everything, built from Discontent's parts: the lists,
Rewind and the copies are [`@discontent/todo-collection`](../../packages/todo-collection),
the controls are the component library, and every save is a commit through the
CMS. What is here is the pages, the colours, and whose copy it is.

## See it with two people

```
pnpm --filter todo two-copies
```

It makes a made-up week (Maya and Leo, a cabin weekend, two shops), builds the
app, and opens each one's copy: <http://localhost:3005> and
<http://localhost:3006>. Put them side by side, tick something on one, take one
offline, drag back through the week. `--fresh` starts the week again, and
`--dev` runs the source.

## Use it

```
TODO_NAME=You CONTENT_DIRECTORY=~/todo pnpm --filter todo start
```

after `pnpm --filter todo build`, then <http://localhost:3005>.

- `TODO_NAME` is the name your saves carry.
- `CONTENT_DIRECTORY` is your copy of the lists (`content` here if you don't
  say). The first save makes it a git repository.
- To share the lists, give that repository an `origin` that everyone can reach:
  a bare repository in a shared folder, or a private one at a host. Everyone
  else clones it and points their own app at their clone.

### What if

The pencil on a list, then **What if… try a plan**: a copy to tick, add to,
reword and take things off, while the list stays as it is. **Use this plan**
puts the changes you pick on the list, as one save that Rewind can show. The
example's cabin list has one, "If it rains".

### Templates and timers

A template is what comes round again, and how long it takes: the washer, 1 hour
15 minutes. One tap puts it on its list, not done, and starts its timer. It is
the same todo each time, so tapping its words shows every time it was done.
Make one under **Templates** on the front page, or from a todo you have.

Any todo can have a timer: tap its words and say how long. The app has one set
of timers for everyone who uses it, so the washer started on the computer rings
on the phone, and stopping it on one stops it on the others. They are not in
the lists' history, and stay with the app that runs them (`TODO_SETTINGS`).

To ring on a phone that is locked, or has the app closed, tap **Turn on alerts**
there once. **Try it**, under Timer alerts on the front page, rings in 15
seconds.

- The app has to be up when the timer ends, and to reach the internet: the
  browser's own push service (Google's for Chrome) is what wakes the phone. It
  is told again every 30 seconds for ten minutes, or until somebody stops it.
- The sound, how loud it is and whether it pops up are the phone's notification
  settings for the app. On a phone set to silent, or in Do Not Disturb, it is
  silent too.
- A timer started while the app is out of reach rings only on that phone, and
  only while the app is open there. It says so, and puts itself right when the
  app is back in reach.
- It needs the `https` address (below), and on an iPhone the app on the Home
  Screen.

### Shopping lists from the recipe editor

On the editor's shopping list, **Export › To my todo app** opens the list here.
Send it again and the lists are brought up to date.

### On your phone

Until you say who may sign in, it answers only on the computer it runs on. On a
Linux computer that is always on, with the recipe editor's content beside it:

```
RECIPES=~/Projects/recipe-content scripts/todo-app.sh install
```

It runs as a service of its own next to the editor, on port 3005, and the
editor's email and password open it. The lists are a repository of their own in
`~/Projects/todo-lists`. `scripts/workstation-editor.sh update` updates both.

Then give it an `https` address: a phone installs an app, and keeps its lists,
from nowhere else. Where a TLS proxy stands in front of the recipe editor, run a
second one on another port that passes on to 3005, keeps `Host`, and sets
`X-Forwarded-Proto: https`. Open that address on the phone, sign in, and pick
**Install app** (Android) or **Add to Home Screen** (iPhone).

Out of reach, the app opens on the lists as the phone last had them, history
and all. Adding, ticking, editing and deleting todos wait on the phone and are
sent when it is back, each with the time you made it.

By hand, or somewhere else, it is these:

| Variable            | What it is                                                                      |
| ------------------- | ------------------------------------------------------------------------------- |
| `CONTENT_DIRECTORY` | The lists.                                                                      |
| `TODO_USERS`        | A folder of the people who may sign in, a file each: a recipe editor's `users`. |
| `AUTH_SECRET`       | What sign-ins are signed with: `openssl rand -base64 32`, once.                 |
| `TODO_SETTINGS`     | Where sign-ins, timers and the phones to alert are kept (`settings` here).      |
| `TODO_NAME`         | The name saves carry. Without it, the start of the email signed in with.        |

With no recipe editor, its script makes the file:
`CONTENT_DIRECTORY=~/todo-people pnpm --filter recipe-editor create-user`, then
`TODO_USERS=~/todo-people/users`.

## Tests

`pnpm --filter todo e2e-start` builds the app and drives both copies on a phone's
screen, and a third that people sign in to, with the phone out of reach and
back. The parts are tested in `test/todoCollection.test.ts`,
`test/todoScreen.test.tsx`, `test/homeTimers.test.ts` and `test/joinCopies.test.ts` at the root.
