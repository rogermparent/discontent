# Easier to cook from

> **Durable doc**: how the recipe page and the cook view treat a finished step,
> a thumb and a wrong tap, and the small window on top of other work.

## A finished step

Done is a tick and the quiet grey, never faded or struck through. Someone goes
back to a finished step to read it ("was that 350 or 375?"), and at 40%
strength it was 2.5:1 on the page. The grey is 5.6:1 light and 7:1 dark.

## A thumb

- **The cook view** draws its controls 44px tall: the scale, One step / All
  steps, New timer and Close.
- **The recipe page** keeps its look. `touch-tall` (the component library's
  `theme.css`) gives a shorter control a clear touch area 44px tall, only where
  the pointer is a finger. An ingredient's label has one too, so nothing
  between two lines is dead.
- **A timer in a step's words** takes the taps just above and below it, which
  used to tick the step. The chip is drawn over every other timer's touch
  area, so two on neighbouring lines each keep their own.

## A wrong tap

- **Clear ticks** replaces both Reset buttons. It is there once something is
  ticked: under the ingredient list, since in the pinned header a thumb met it
  all the way down the page, and beside "Instructions".
- Then it says "Ticks cleared" and is **Undo** until the next tick. No clock is
  on it, and the cook view's place comes back as well.
- **Cancelling a timer** that is still going leaves its row's place to
  "Cancelled …, Undo" for ten seconds, longer under a mouse or a keyboard's
  focus. It comes back ending when it would have, and rings at once if that
  went by. The phone's alert is taken back at the cancel and asked for again.
  A finished timer's Clear and an alarm's Stop have none.

## The small window

On a computer, **Small window on top** in the cook view opens a window that
stays above other work (Document Picture-in-Picture: Chrome and Edge). It has
the step with its Back and Done, what the step uses, and every timer.

- It is the page's own window (`View/Timers/SmallWindow.tsx`): React draws into
  it, so there is nothing to sync, and it closes with the tab.
- It lives above the pages, with the timers. The cook view draws its step into
  it, so another dish's cook view changes the step, and with the cook view
  closed the timers stay. With no timer either, closing the view closes it.
- The countdown runs on the small window's own clock while it is open: the
  page behind other work is hidden, and a hidden page's clock is slowed.
- No button where the browser has no such window, or where the pointer is a
  finger: a phone can't show one, even where its browser says it can.
- Not there: a way to open it from any page but the cook view.
