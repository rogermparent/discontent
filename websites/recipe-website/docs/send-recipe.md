# Send or print this recipe

> **Durable doc**: the button beside the bookmark on a recipe page, and when a
> link may be sent; and printing.

It opens a sheet with what to send and what will be sent, then hands it to the
phone's own share sheet. Copy is beside Send, and is the only button where a
browser has no share sheet. In the editor, its owner has three choices:

- **Link to your public site**, which anyone can open. A chat app shows its
  photo, name and description (`readShareMetadata.ts`), and the sheet previews
  that.
- **Link to this editor**, the recipe as it is now, for whoever can reach the
  editor. The choice says who that is.
- **The recipe as text** is the whole recipe in plain words, at the amounts on
  the screen: the scale, a drink's oz, ml or parts, the picked alternatives and
  a plan's fill-ins. The times stay the recipe's own, and a scaled one says so.
  Its source is credited last.

A link carries the same scale and picks (`?scale=`, `?pick=`, `?fill=`), so the
page opens as the sender sees it.

## The link to the public site

Its address is Settings › Export › Site address, or the one this device was
given on `/drinks/menu`. The workstation sends that setting to its mirrors with
the other site settings (`SITE_KEYS`), so Share is the same on each.

**Never one that opens nothing.** The public site only has what was published,
so a new or renamed recipe isn't there yet. When the sheet opens, the browser
asks the public site for the page, as whoever gets the link will:

| The site says                              | The link                                                 |
| ------------------------------------------ | -------------------------------------------------------- |
| a page with recipe data                    | offered, and picked first                                |
| 404, or some other page                    | off: "Not on your public site yet"                       |
| nothing, or an error                       | off: "Couldn't reach _the name_ to check it's there"     |
| no address is set                          | off for the owner, with where to set it                  |
| (not asked) it is the editor's own address | off: "set to this editor's own", with where to change it |
| the reader isn't signed in                 | not shown on the editor                                  |

An editor's own address set as the public site's would pass for one: its page
has the recipe, and always the newest. So an address on the machine this page is
open at, on the one set for the editor, or on a home network is never asked and
never sent, and Settings › Export refuses to save it. Opened at yet another
address, the editor can't tell: it says which name it couldn't reach.

With the link off, the text is picked, and it needs nothing published. The text
never holds an address only this network can open: a link becomes its words, and
such an address is dropped.

On the public site every visitor has the button. The page is there already, so
nothing is asked, and there is one link, "A link".

### Whether it is the recipe as it is here

A recipe changed since the last publish still has a working link, to the older
version. The link stays picked, and the sheet says so, with when the site was
built (`/library/about`) and a way to Build and Deploy.

**The published page itself says what it was built from**, so nothing is written
down at Deploy, and a deploy from another machine or a second checkout counts
like any other. Every recipe page of both apps carries a mark
(`common/library/recipeMark.ts`), which the sheet compares:

- `recipe-version`: `recipeVersion`, a stamp of every field the public site
  shows. A change to a field it doesn't show is no difference.
- `recipe-photo`: the photo's size in bytes, since a new photo often has the old
  one's name (`image.jpg`).

A page built before 25 December 2026 has no mark: "It can't say if it's up to
date until your next Deploy."

It is the recipe that is compared, not the page around it: new code, another
theme, or a changed gram or nutrition bank isn't told. A mirror that is behind
the workstation would call a newer public page the older one until it syncs.

## The link to the editor

Its address is Settings › Export › This editor's address, or the one this page
is open at, which on the machine it runs on may be `localhost`. Reading a recipe there needs no sign-in. `editorReach` (`common/util/recipeLink.ts`) says who can open it, by the address:

| Opened at                                       | Said                                    |
| ----------------------------------------------- | --------------------------------------- |
| `localhost`                                     | "Opens on this computer only"           |
| a private address, `.local`, `.ts.net` and such | "Opens only on your own network"        |
| any other name                                  | "Opens where _the name_ can be reached" |

It is never picked by itself, and its preview has no photo: a chat app can't
reach the editor to fetch one. A visitor to the editor isn't offered it.

## The app's own menu on a held link

In the installed editor, an owner's **Share…** on a recipe's link has the same
two links, each with Send and Copy (`editor/src/pwa/ShareRecipe.tsx`). It stands
in for "Copy link" and "Share…", which send the address the link has. An action
that says `sends` does that (`AppShell/itemActions.ts`). Links to anything else,
and a guest's menu, keep those two.

## Print

**Print** is in the same sheet, and says the size: "Print at 2×". The paper is
the recipe page at the amounts on the screen, which the browser's own Print
gives too.

- Under the name, when it isn't one batch: "Made at 2×: the amounts are for 2×
  the recipe. The times are the recipe's own." A drink says how many drinks.
- Every box is empty, to tick by hand: the ticks on the screen are today's.
- Dark on white whatever the theme (`print-paper` in the component library's
  `theme.css`, the public shopping list's too).
- A recipe with alternatives prints every one of them, as before.
- The sheet closes first and prints once it has gone (`onCloseAutoFocus`).

## Code

- `common/util/recipeAsText.ts`: the text. `common/util/scaledAmount.ts` is how
  one amount reads, shared with the page's own (`Multiplyable`).
- `common/util/recipeLink.ts`: the address on either site.
- `common/components/View/SendRecipe/`: the button and the sheet;
  `PrintedSize` is the line on the paper;
  `useLinkState.ts` asks the public site, only ever from the browser;
  `linkWords.tsx` is what is said of each link.
- `common/controller/data/readRecipeMark.ts`: a recipe's mark, for its page.
- `export/public/_headers`: `/recipe/*` may be read from another address, which
  the asking needs. Cloudflare Pages allows it by default.

## Not done

- The pages drawn away from the editor (`/away`) send text only: they aren't
  told the public address.
- Plans and tags have no such button. A shopping list has its own link
  (`list-link.md`).
