# A shopping list as a link

> **Durable doc**: Export › **A link they can tick** on `/shopping`, the same
> button on the public site's list, and the page the link opens (`/list`).

Whoever gets the link opens the lines on their own phone and ticks them there.
There is nothing to install and nothing to sign in to.

## What the link holds

`https://<public site>/list#t=Cabin&a=Produce&i=4+lemons&n=1`

- **What is left to buy, in the page's words, by aisle, and the list's name.**
  Ticked lines stay off it. Nothing says which recipe or plan a line came from,
  and there is no id and no address of the editor in it.
- **All of it is after the `#`**, which browsers don't send. The public site
  never receives a list, so nothing needs publishing for a new one, and only the
  people who have the link can open it.
- `n`, last, is the number of lines. A link an app cut short is missing it, and
  the page then says that lines may be missing.
- 200 lines or 8,000 characters at most. Past that the choice is off, and says
  to pick one store or send the text.

## What it is not

It is a copy. Ticks stay on the phone they were made on, for a month; the sender
doesn't see them, and a later change to the list doesn't reach the link. The
dialog and the page both say so. Two people shopping from one list live is the
editor's own `/shopping` (`shopping-live.md`), which needs a sign-in.

## Into the editor

The public site's `/shopping` can't reach the editor, and doesn't know where it
is. The link is how a list gets from one to the other:

- **Share the link to the installed editor.** Its share target
  (`src/pwa/shareTarget.ts`) knows a list's link and opens
  `/shopping/receive`: the lines, each with a box to leave it out, which list
  they go on, and Add.
- **Paste it in the add box on `/shopping`.** The link becomes its lines there,
  to edit before Add.

Shared while the editor is out of reach, it is kept with the other changes
(`away-changes.md`). At home "Done away from home" lists it with **Open it**,
since its lines are for a person to pick.

Any site's list link is read, since nothing is added before the lines have been
looked over. They go on as typed lines, so they merge and find their aisles as
those do.

## Into the todo app

**To my todo app**, on the same dialog, opens the list in the
[todo app](../../todo): its `/bring` page says what it will add, and adds it on
a tap, as one save.

- With stores on, each store's lines go on that store's own list there, and the
  lists are seen together under this list's name. Untick it for one list.
- Sent again, it brings the lists of those names up to date. New lines go on,
  lines gone from here come off, and nothing doubles. What was ticked, added or
  reworded there stays.
- One way: ticks there stay there.
- The todo app's address is asked for once and kept on the device
  (`todo-address`). Only whoever runs the editor is offered it.

It is the same link with one more mark: `l=Co-op`, the list that the aisles after
it go on. The page for others (`/list`) skips it.

## When it is offered

The editor asks the public site for `/list/list.js` first, from the browser, as
"Send this recipe" asks for a recipe (`send-recipe.md`). The choice is off, with
why, until the site has been published once with this page in it, and where no
site address is set. The public site's own `/shopping` always has the button.

## Code

- `packages/todo-collection/listLink.ts`: the format, writer and reader, which
  the todo app reads too. `common/util/listLink.ts` makes a list from the page.
- `common/components/ShoppingPage/SendToTodo.tsx`: "To my todo app".
- `common/components/SharedList/page.ts`: the page, written out as HTML and
  served by `export/src/app/list.html/route.ts`. A content page with the slug
  `list` would be written to the same file: don't make one.
- `export/public/list/list.js`: its script, hand-written, with a reader of its
  own. Change the format in both; `test/listLink.test.ts` compares them.
- `common/components/ShoppingPage/ReceiveList.tsx`: the page a list lands on in
  the editor (`editor/src/app/(recipes)/shopping/receive`).
- `common/components/ShoppingPage/ShareSite.tsx`: tells Export where the public
  site is (`editor/src/app/(recipes)/shopping/layout.tsx`).
