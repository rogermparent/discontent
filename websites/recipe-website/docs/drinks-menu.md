# The guests' drinks menu, a round, and a party's amounts

> **Durable doc**: how `/drinks/menu` (the editor) and `/menu` (the public
> site) fit together, what must be live before a party, `/drinks/bar`, which
> takes guests' orders at home, `/drinks/round`, which makes several drinks at
> once, and `/drinks/party`, which says what to buy.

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
  one typed on `/drinks/menu`, which counts on that device only (a mirror
  gets the setting from the workstation). It must answer before the code is printed. A code printed for
  one address doesn't follow the site to another, though the `pages.dev` address
  keeps working after a domain is attached.

## What a guest can reach

- **Never the editor.** This code holds the public site's address and nothing
  else's; an address that only works at home is refused
  (`common/config/siteAddress.ts`). The bar's code (below) opens a small server
  of its own, which isn't the editor either.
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
| `common/components/GuestMenu/menu.js`     | Its script, hand-written as `sw.js` is; the bar's page runs it too  |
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

## The bar

**Drinks › Take orders** (`/drinks/bar`, signed in): guests at home scan a code,
order from their own phones, and their orders line up on the host's. **Ready**
tells the guest's phone to come and get it.

- **It works on the home Wi-Fi only.** Nothing is put online, and nothing needs
  publishing. The code opens this machine's own address, such as
  `http://192.168.1.20:3080/…`. A guest on mobile data can't reach it.
- **Open the bar** starts from the menu made on `/drinks/menu` in that browser.
  Change that menu later (a drink ran out) and **Use the changed menu** puts it
  on the same code.
- **The line** is oldest first. "Not ready" puts an order back where it was.
  "Can't make it" takes it off, and the guest's phone says to ask the host.
  "Make them all as one round" hands the line to `/drinks/round`.
- **A guest's phone** shows how many orders are ahead of theirs, and keeps that
  through a reload or a second scan. It asks every four seconds while an order
  waits.
- **Both pages have to be open.** A page on a plain `http://` address can't
  send a phone alert, so a guest whose phone is locked sees "Ready" when they
  next look. The host's page keeps its screen on and buzzes for a new order.
- **Closing** deletes the orders and the names on them, and ends the code. It
  closes by itself after 12 hours. Each opening makes a new code, so a card
  printed for one night doesn't open the next.

### What guests can reach there

The bar is not a page of the editor. It is a server of its own
(`editor/controller/bar/server.ts`), in the editor's process, on a port of its
own, that listens only while the bar is open.

- **Four things are answered**: the menu's page and script, its drinks, those
  drinks' photos, and orders. Anything else is a 404: it has no route to a
  recipe, a page or an API.
- **It listens on one private address**, never on every interface, and drops a
  connection from outside the home network even if a router let one in. Docker's
  and a VPN's networks aren't offered (`places.ts`).
- **The code's ten letters are the way in.** Without them there is no menu and
  no ordering.
- **An order is counts of drinks on the menu, and a name.** Names are cut to one
  line of 40 characters and shown as text. A phone can send 12 in ten minutes.
- **A guest is told only of their own orders**, by an id their phone made up.
  Sent twice because an answer was lost, it is still one order.
- **The orders are in** `<settings>/bar/bar.json`, readable by the editor's user
  alone, never in the content repository. A restart of the editor picks them up
  on the same address and code.

### Setting it up

Usually nothing. The host's machine has to be on the same network as the
guests, and a firewall on it has to let port 3080 in. Open the link under the
code on a phone before the party: if it opens there, it works for everyone.
Many routers keep a guest Wi-Fi apart from the rest of the house, and phones on
such a network can't reach it.

- `RECIPE_BAR_PORT` (default 3080; the next nine are tried if it is taken).
- `RECIPE_BAR_HOST`: this machine's home address, when it has several and the
  page's guess is wrong.

The parts: `common/util/bar.ts` (what both sides share),
`editor/controller/bar/`, `editor/src/app/api/bar/route.ts` (the host's side)
and `editor/src/drinkBar/` (the page).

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

## A party's amounts

**Drinks › Work out what to buy** (`/drinks/party`, signed in): people, how many
of them aren't drinking alcohol, and hours, as a buying list that goes onto the
shopping list in one add. The editor's alone.

- **The rule**: two drinks each in the first hour and one each hour after
  (Food52; America's Test Kitchen's "guests × (hours + 1)" is the same), 2 lb of
  ice a person (the top of Reddy Ice's one to two). The page names and links
  them, and every amount can be changed (`PARTY_RULES`, `RULE_SOURCES`). An
  ounce of juice to a lime (`OUNCES_IN_ONE`, the round's), eight pieces to a
  fruit and 4 oz of mixer "to top" are our own.
- **Two pots**: drinks with alcohol are shared among those who drink it, and
  zero-proof ones among those who don't. Within each, drinks share evenly; a
  typed count stands and the rest make up the difference.
- **What's served** is his own drinks, or wine, sparkling wine, beer, spirits
  and mixers, and soft drinks, which need no recipe (`houseDrinks`).
- **The list** is whole bottles (750 ml), liters of mixer, and fruit counted
  from the juice and the garnishes. Other things are in the recipe's measure.
  Water is left out, and ice is counted by the person, not from the recipes.
- **A linked syrup** is bought as its ingredients, in whole batches, when its
  yield says how much it makes ("about 1 cup"). When it doesn't, the list names
  the syrup and the ounces needed.
- **A pitcher** with no count of glasses is taken at 5 oz a glass, and its row
  says so.
- The lines are plain text ("3 bottles gin"), so the list merges them with a
  recipe's own. Adding twice adds twice, as any add does.

`common/util/partyDrink.ts` reads a recipe on the server;
`common/util/partyAmounts.ts` counts in the browser, and keeps the party there
for a month (`drinkParty`). The screens are in `editor/src/drinkParty/`.
