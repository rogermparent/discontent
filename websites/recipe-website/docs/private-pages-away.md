# Your own pages, away from home

> **Durable doc**: the pages only the owner sees, with the editor out of reach:
> what the device keeps for them, who can read it, when it goes, and what can be
> changed there.

Since 2027-01-02 the installed editor opens these with the editor out of reach,
beside the pages made from the recipes ([agent-epic-72.md](agent-epic-72.md)):

| Page                       | Away                                                         |
| -------------------------- | ------------------------------------------------------------ |
| `/leftovers`               | read, added to, eaten, moved, edited                         |
| `/made`, the kitchen diary | read, an entry changed or removed; not the cook's own photos |
| `/books`, `/books/<id>`    | read and searched                                            |
| `/make`, `/drinks`         | count from what's on hand as saved; `/make` can change it    |
| A recipe's page            | its log, and "3 portions in the fridge"                      |

What is changed waits and is made once at home
([away-changes.md](away-changes.md)). A page shows what waits as if it were
done: `useMineNow` puts the waiting changes over the kept document
(`leftoverAfter`, `withCookedChanges`, `shelfAfter`: the same rules the editor
writes by).

## What is kept, and who can read it

One document, `GET /library/mine` (`editor/src/away/mine.ts` is its shape): the
leftovers, the log, the books' index lines and what's on hand.

- **The owner's alone.** The route answers a signed-in owner and nobody else. The
  public site has no such address and no reader of any of it
  (`test/exportInventoryGuard.test.ts`). It is apart from the library, which the
  public site publishes: never move a field from here to there.
- **On the device** the worker keeps it at `/__mine__` in `library-v1`, only under
  a known owner session, and stamps it with that session's end. After that it
  answers nobody. It is not in a page's own storage.
- **Signing out deletes it**, with the library and the kept pages. So does the
  editor saying the session is over, and a keep begun before a sign-out never
  lands after it.
- **No photo.** The cook's own are private and large; the diary says they open
  when the editor is back.

## When it is brought up to date

`keepMine()` in `editor/public/sw-away.js`: with the library when a page opens, at
most once a minute, and at once when the app is put away or a waiting change has
been made. The editor answers 204 when the device has the same one already.
A device that never opened the app at home says "This isn’t on this device yet".

## Not done

- `/drinks/menu` and `/drinks/bar` need the editor: one makes an address for
  guests, the other is a live line of orders.
- Adding a cookbook, or a page of one, away: reading the photo is the editor's.
- Settings, `/curator`, `/jobs` and Sync & upkeep are about the editor itself.
- A recipe's edit form still has to be opened at home.
