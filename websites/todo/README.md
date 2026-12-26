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

### Shopping lists from the recipe editor

On the editor's shopping list, **Export › To my todo app** opens the list here.
Send it again and the lists are brought up to date.

There is no sign-in, so it answers only on the computer it runs on. Anyone who
can open it can change the lists.

## Tests

`pnpm --filter todo e2e-start` builds the app and drives both copies on a phone's
screen. The parts are tested in `test/todoCollection.test.ts`,
`test/todoScreen.test.tsx` and `test/joinCopies.test.ts` at the root.
