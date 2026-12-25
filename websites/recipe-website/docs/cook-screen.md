# Easier to cook from

> **Durable doc**: how the recipe page and the cook view treat a finished step,
> a thumb and a wrong tap.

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
