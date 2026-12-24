# The guests' drinks menu, and a round

> **Durable doc**: how `/drinks/menu` (the editor) and `/menu` (the public
> site) fit together, what must be live before a party, and `/drinks/round`,
> which makes several drinks at once.

The host picks the night's drinks in the editor and gets a QR code. Guests scan
it and get the menu on their own phones: each drink's name, photo, what's in it
and its glass, zero-proof marked. They tap what they'd like, then show the
screen or send it as a message.

## Making one

1. Signed in, **Drinks › Make a menu they can scan** (`/drinks/menu`).
2. Add drinks one by one, or a plan's or collection's all at once. Give it a
   title, and list what else is on offer ("Beer, wine").
3. Read the line under the code. It says whether the public site has every
   drink, asked from this browser.
4. Show the code on the phone, print the card for the bar, or copy the link.

The menu being made is kept in the browser (`drinkMenu` in
`common/state/kinds.ts`). Changing it makes a new code; a code already printed
keeps showing the menu it was printed with.

## What must be live

- **The public site, published with this code in it once** (Build, then
  Deploy). A new menu needs no publishing: it is all in the link.
- **Published again after adding or changing a drink**, or guests see the old
  words. A drink the site doesn't have shows its name and "Ask what's in it".
- **The address the code points at**: Settings › Export › Site address, or the
  one typed on `/drinks/menu`, which counts on that device only (a mirror has no
  Export page). It must answer before the code is printed. A code printed for
  one address doesn't follow the site to another, though the `pages.dev` address
  keeps working after a domain is attached.

## What a guest can reach

- **Never the editor.** The code holds the public site's address and nothing
  else's; an address that only works at home is refused
  (`common/config/siteAddress.ts`).
- **Only the menu.** `/menu` is a page of its own, outside the app and its
  layout: no masthead, search, links or service worker, and a policy that lets
  it load only its own script, the drinks' files and their photos.
- **Only the drinks on it.** Each drink is its own small file,
  `/menu/drink/<slug>.json`, and the phone asks for those on the link. Only
  drinks have one.
- **The list stays in the link**, after the `#`, which browsers don't send. The
  host can't see who opened a menu or what they picked.
- The public site is still public: a guest who deletes the end of the address
  is on it, as anyone could be.

## The parts

| Part                                      | What it is                                                          |
| ----------------------------------------- | ------------------------------------------------------------------- |
| `common/util/menuLink.ts`                 | The link: `t` title, `d` drinks, `a` also on offer                  |
| `common/util/qr.ts`                       | The QR encoder                                                      |
| `common/util/menuIngredients.ts`          | "Gin, Campari, sweet vermouth" from the recipe's lines              |
| `common/controller/data/readDrinkMenu.ts` | What a guest is told about a drink; what the maker lists            |
| `common/components/GuestMenu/page.ts`     | The page, written out as HTML (`export/src/app/menu.html/route.ts`) |
| `export/public/menu/menu.js`              | Its script, hand-written as `sw.js` is                              |
| `editor/src/drinkMenu/`                   | The maker                                                           |

- `menu.js` reads the link on its own, since that page loads none of the app.
  Change the link's format in both; `test/guestMenu.test.ts` compares them.
- The route is `menu.html`, so the build writes a file a host serves at
  `/menu`. A content page with the slug `menu` would be written to the same
  file: don't make one.
- Ingredients leave out garnishes, optional extras, ice and water, and the page
  says so beside "Allergies? Ask your host."
- A drink's old slugs have a file too, so a rename doesn't break a printed code.
- It adds one file a drink to the site's 20,000.

## A round

**Drinks › Mix a round** (`/drinks/round`, signed in) is for the person at the
bar: how many of which drinks, then one screen to make them all from. It is the
editor's alone, so it needs no publishing.

- Drinks come from the finder, from the menu made in this browser, or from what
  guests sent, pasted in ("2 × Negroni" a line, as `menu.js` writes it; several
  messages at once are fine).
- **Get ready** adds up the glasses, the juice to squeeze and about how many
  fruit, syrups and other recipes to have made, ice, and what to get out.
- **Make them** gives each drink's pours for all its glasses, with one glass's
  beside them. Stirred drinks come first, then shaken, then anything fizzy.
- A recipe that makes a pitcher or a bowl is counted by the batch.
- Ticks last 12 hours and survive a reload (`drinkRound`). "Same again" clears
  them.

`common/util/round.ts` does the counting, in the browser;
`common/util/roundDrink.ts` is a recipe as a round needs it, read once by
`common/controller/data/readDrinkRound.ts`; the screens are in `editor/src/drinkRound/`.
