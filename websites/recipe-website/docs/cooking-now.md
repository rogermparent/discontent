# Cooking now, and a timer for anything

Roger, 2026-12-24, ideas 41 and 42 of his recipe app page: several dishes on
the go in the cook view, a strip that leads back to them, and a timer that no
recipe step mentions.

## Dishes on the go

- **On the list** once a recipe is opened in the cook view. Ticks on a
  recipe's page move a dish that is on it, and never put one there.
- **Off it** when the recipe's last step is done, by the strip's ✕, 12 hours
  after it was last opened or moved on, or at sign-out. Unticking the last step
  in the cook view puts it back.
- **Kept** in the app's stored state, `cooking-now` (`state/kinds.ts`): name,
  step, and the address it was opened at (a plan's scale, pick and fill-ins).
  Ticks, scale and timers are in their own places, so nothing is copied.
  Only the cook view changes that address. The recipe's plain page, opened
  meanwhile, doesn't, and a timer's link and its phone alert use it too.
- **One dish a recipe.** Timers and ticks go by the recipe's page, so two
  batches of one recipe with different picks are one dish, the last opened.
- **Drinks are not kept.** A bar view shows the row, so the roast is a tap away.
- **In the cook view**, a row under the name (`DishSwitch`), once there is a
  second dish. It replaces the address, so Back doesn't walk through every
  switch.
- **On every other page**, a strip above the tab bar (`CookingStrip`). It names
  the dish whose timer is up first, else the last one worked on.
- **A running timer is shown once.** On a chip or the strip, it is no row in the
  tray. Paused and finished timers always have their row.

The strip is the last thing in the timers' floating tray (`View/Timers`), so
`--timer-tray` is the room both take. On a phone, whatever sticks above the tab
bar adds it to its `bottom`, and the footer to its margin.

## A timer for anything

- **From** the cook view, the phone's menu ("New timer") and search's Actions.
- A name (or "Timer") and 1 to 1,440 minutes. Several can run at once.
- Its page is `/` (`OWN_TIMER_PAGE`): the phone alert needs one that stays the
  same wherever the timer is stopped, and a recipe's would make it that
  recipe's. A tap on the alert brings any open window forward.

## More time

`+1 min` and `+5 min` are beside Stop on a ringing timer, and behind the clock
at the start of any other timer's row. A finished timer runs that long from
now; the others run that much longer. The phone's alert moves with it: a new
start for the same timer takes the old one's place, and a ringing one is taken
back first.
