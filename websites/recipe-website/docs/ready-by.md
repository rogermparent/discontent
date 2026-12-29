# "Ready by": one recipe, counted back from when you want it

On a recipe that takes an hour and a half or more, "Ready by…" sits under its
times. Pick a time and a day, and every step has a time to start: each rise,
chill and bake, on the evening before where that is what it takes. It is on both
sites, makes no request and asks no model, so it works offline.

- `common/util/readyByRead.ts`: the steps, read on the server with the dinner
  clock's reader, once for each path through the alternatives.
- `common/util/readyBy.ts`: the layout, over `dinnerClock.ts`, and the night.
- `common/components/View/ReadyBy/`: the page's part, one line in `Body.tsx`.
- What is picked is `ready-by` in the app's stored state (`app-state.md`).

## Its rules are the dinner clock's

[`dinner-clock.md`](./dinner-clock.md) has them: a time is never shortened, a
range counts its longer end, and a time the recipe doesn't give is "about". Two
things differ:

- **Nothing is left to the day before.** A plan has Make ahead for that; a
  recipe on its own has nowhere else to say it.
- **A wait and a bake have a line each**, so each has its own time.

A long wait written as a range ("chill 4 to 24 hours") counts its shorter end,
as Make ahead does: the longer end is how long it may, not how long it must.

## A start at 3 AM

Between 11 PM and 6 AM, a step to start, work by hand, or food to take off the
heat is said once, with its time. A wait alone needs nobody. If the time picked
is itself late (11 PM to 3 AM), staying up for it isn't news.

What it then offers, and never does by itself:

1. **A longer wait, only as the step itself allows it** (`otherWaits`): up
   to a range's high end, or as long as it keeps; "or overnight", 8 to 12 hours,
   since "1 hour, or overnight" doesn't allow four. "At least" with
   no upper end counts as overnight for a chill, a freeze, a soak or icing that
   sets, never for a dough left out or meat in a marinade. The least that keeps
   everyone in bed is used. When there is no longer time for it, it is given up
   and the recipe's own wait stands.
2. **A later ready time** with no step at night, where no wait can be longer.

A wait the recipe only mentions ("you can also refrigerate the rolls overnight")
isn't put in the list. It is quoted under it, with its step, up to three.

## Too late, or running late

As on a plan: a step is ticked when it is started, and the page then says the
earliest time with every wait whole. One tap moves the ready time.

## Where it isn't

- A recipe under 90 minutes, by its steps.
- One that cooks by the pound, or "until done", and gives no cook time.
- One with more than 16 ways through its alternatives, except the first.

## Not known

- It was written without the real recipe book at hand: what it makes of about
  260 recipes with long waits is untried.
- Phone alerts for a step's start. The kitchen timers' alerts could carry them.
