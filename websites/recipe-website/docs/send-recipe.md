# Send or print this recipe

> **Durable doc**: the button beside the bookmark on a recipe page, and when a
> link may be sent; and printing.

It opens a sheet with two choices and what will be sent, then hands it to the
phone's own share sheet. Copy is beside Send, and is the only button where a
browser has no share sheet.

- **A link** opens the recipe on the public site. A chat app shows its photo,
  name and description (`readShareMetadata.ts`), and the sheet previews that.
- **The recipe as text** is the whole recipe in plain words, at the amounts on
  the screen: the scale, a drink's oz, ml or parts, the picked alternatives and
  a plan's fill-ins. The times stay the recipe's own, and a scaled one says so.
  Its source is credited last.

A link carries the same scale and picks (`?scale=`, `?pick=`, `?fill=`), so the
page opens as the sender sees it.

## When there is a link

**Never the editor's address.** The link is built from the public site's
address alone: Settings › Export › Site address, or the one this device was
given on `/drinks/menu`.

**Never one that opens nothing.** The public site only has what was published,
so a new or renamed recipe isn't there yet. When the sheet opens, the browser
asks the public site for the page, as whoever gets the link will:

| The site says              | The link                                                  |
| -------------------------- | --------------------------------------------------------- |
| a page with recipe data    | offered, and picked first                                 |
| 404, or some other page    | off: "Not on your public site yet"                        |
| nothing, or an error       | off: "Couldn't reach the public site to check it's there" |
| no address is set          | off for the owner, with where to set it                   |
| the reader isn't signed in | not shown on the editor                                   |

With the link off, the text is picked, and it needs nothing published. The text
never holds an address only this network can open: a link becomes its words, and
such an address is dropped.

On the public site every visitor has the button. The page is there already, so
nothing is asked.

A recipe changed since the last publish still has a working link, to the
version that was published.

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
- `common/util/publicRecipe.ts`: the address on the public site.
- `common/components/View/SendRecipe/`: the button and the sheet;
  `PrintedSize` is the line on the paper;
  `useLinkState.ts` asks the public site, only ever from the browser.
- `export/public/_headers`: `/recipe/*` may be read from another address, which
  the asking needs. Cloudflare Pages allows it by default.

## Not done

- The installed app's own menu on a held link still shares that link's own
  address, the editor's (`AppShell/LinkMenu.tsx`).
- The pages drawn away from the editor (`/away`) send text only: they aren't
  told the public address.
- Plans and tags have no such button. A shopping list has its own link
  (`list-link.md`).
