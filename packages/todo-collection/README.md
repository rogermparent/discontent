# @discontent/todo-collection

Todo lists that remember everything that happened to them, for any Discontent
site. [`websites/todo`](../../websites/todo) is a whole app around it, and
little more than its pages, its colours and whose copy it is.

## What a page gets

- **A list, or several together.** `TodoScreen` shows one list, or a view of
  several with a section for each. A view holds no todos: each one stays on its
  own list, and taking the view away changes nothing else.
- **Rewind.** The whole history runs along the bottom: a dot for each save, in
  the colour of whoever made it. Drag back and the page shows the list as it
  was, with **Put back** on whatever is different now. Only saves about the
  lists on screen are there.
- **Copies.** Each person has a whole copy, which works offline. Two copies are
  joined todo by todo and field by field, and a person is asked only about a
  field that both changed. An evening apart shows as two lines, and either can
  be looked at.
- **A todo's life.** Tap its words: every change to it, by whom, and a way back
  to each.

- **What if.** A plan to try on a list, or on lists together (`PlanScreen`). It
  holds only what is different (`controller/plan.ts`), so the list can go on
  changing under it. What you pick of it goes on the list as one save.

- **What a todo carries**, after Emacs org mode (`controller/attached.ts`):
  several timers with names, a day to start it (`scheduled`) and a deadline, how
  it repeats, tags and a priority. Each is a field of its own and is left out
  where there is none. One that repeats is done with `doneFor`, which moves its
  dates and leaves it on the list; it names the date it was done for, so a phone
  that says it twice does it once.
- **One line of typing.** `controller/quick.ts` reads "Laundry every sat
  washer:1h15m dryer:55m #home", and org mode's own way of writing it. The page
  shows what it took before anything is added.
- **An agenda.** `AgendaScreen` has what is dated, of every list, day by day
  (`controller/agenda.ts`).

- **Templates and timers.** A template says what comes round again, what it
  carries and how long it takes, and one tap starts it (`useTemplates.ts`). A
  todo's only length is `minutes`; `timers` are for more, or one with a name.
  The timers themselves are [`@discontent/timers`](../timers), and
  not in the lists.

- **Alerts for what is due.** `DueClock` (`server/dueClock.ts`) looks at the
  lists once a minute and has each phone told on the timers' push path, by the
  clock where that phone is. It remembers only up to when each was told, so what
  is changed meanwhile is right. The site's service worker shows the alert
  (`websites/todo/public/sw-due.js`), whose answers are changes like a page's.

- **Out of reach.** Adding, ticking, editing and deleting todos wait on the
  device (`controller/changes.ts`), show at once, and are sent in order when the
  app answers, with the time they were made.

- **A list from another app.** `BringScreen` takes in a list sent as a link
  (`listLink.ts`): it says what it will do, and does it as one save. Sent again,
  the list is brought up to date. The recipe editor's shopping list sends this
  way.

## Putting it in a site

1. Say whose lists they are, and where (`TodoPlace`): a folder of their own,
   which becomes a git repository at the first save.
2. Make the buttons with `createTodoActions({ place, revalidate })`, and export
   a thin wrapper for each from a `"use server"` file. `place` answers null for
   someone who may not, so sign-in stays the site's.
3. Answer `POST /api/sync` with `answerSync(request, place)`, and
   `POST /api/change` with `answerChange(request, buttonsAt)`.
4. Draw `HomeScreen` and `TodoScreen` with `readTodoData(contentDirectory)`.
   They link to `/list/<id>` and `/together/<id>`, and to `AgendaScreen` at
   `/agenda`. Put `BringScreen` at
   `/bring` if other apps should send lists here, and `PlanScreen` at
   `/plan/<id>`.
5. For a page that opens out of reach, draw `KeptScreen` at an address a service
   worker keeps, and have it answer for the others
   (`websites/todo/public/sw.js`).
6. Answer `/api/timers` with `answerTimers`, start its clock with the server, and
   load `sw-timers.js` in the service worker (`../timers`).
7. For deadlines that ring, start one `DueClock` with the server, on the timers'
   `phones`, and load `sw-due.js` after `sw-timers.js`.
8. Have Tailwind look in this package's `components`, the timers' and
   the component library's (`@source`). The colours are the kit's own tokens.

## How it is kept

| What           | Where                               | Holds                                             |
| -------------- | ----------------------------------- | ------------------------------------------------- |
| A todo         | `todos/data/<id>/todo.json`         | its words, tick, list, place, and what it carries |
| A list         | `lists/data/<id>/list.json`         | its name                                          |
| Lists together | `together/data/<id>/together.json`  | a name, and which lists                           |
| A plan         | `plans/data/<id>/plan.json`         | its name, and what is different                   |
| A template     | `templates/data/<id>/template.json` | its words, list, timers, tags and priority        |

- **Who and when are nowhere in the records.** Every save is a commit, and the
  history is read from those (`packages/cms/docs/copies.md`). A record that
  said it too could disagree.
- **Dates have no time zone.** "2026-12-31T17:00" is five o'clock wherever the
  phone is, as on a calendar on the wall (`controller/dates.ts`).
- **An id is never the words.** Two copies can both add "Milk" while they are
  apart, and a rename moves no file.
- **A todo's place is a number of its own**, halfway between its neighbours
  after a move, so moving one changes one file and two copies can both move
  things.
- **Deleting a list deletes only the list.** Its todos stay, so bringing it
  back brings them all.
- **Offline is about one copy**, so it is noted in its git directory and never
  sent.

`components/history.ts` puts the history in words and is pure. The strip itself
is `component-library/components/Rewind`, and knows nothing about todos.
