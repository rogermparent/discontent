# "Eat at": a whole dinner on one clock

Set a time on a meal plan and every dish's steps become one list, each with
when to start it, counted back from the table. It is at the top of Cook, with a
short panel in Plan's rail, on both sites.

- `common/util/dinnerSteps.ts`: a recipe's steps as work and waits. Runs on the
  server (`readPlanPage`), for a meal plan only.
- `common/util/dinnerClock.ts`: the layout, running late, the oven.
- `common/util/dinnerMeal.ts`: which rows make one meal; a week has several.
- `common/components/GroupDetailPage/DinnerClock.tsx`, `dinnerClockState.ts`:
  the page's part.

## Two rules

- **A time is never shortened.** A range counts its longer end. When there is
  too little time, or a step starts late, the meal moves.
- **A time is never made up.** A step with none takes a share of what the
  recipe's own prep or total time leaves, else five minutes, and everything
  timed through it says "about", rounded down to five minutes.

## Reading the steps

Times are `findStepTimes`', the reader behind the timer buttons. A long wait is
`prepSteps.ts`', and `daysBefore` decides which day it falls on, so this list
and Make ahead agree. Steps up to a wait that needs the day before are left off,
with a line saying so; a chill that also fits on the day can be put back.

- "Up to 30 minutes" is the longer end of cooking, but no wait at all for
  something that only may sit that long.
- "Meanwhile" runs beside the step before it.
- **Cooking with no time** ("until it reaches 165°F", "15 minutes per pound")
  takes the recipe's cook time. With none, the dish is left off the list and the
  page says why. It is never counted as a few minutes.
- Where the steps' cooking falls more than a quarter short of the recipe's cook
  time, the rest goes to the longest stretch.
- A step with an internal temperature says to go by the thermometer.
- Two methods in one recipe ("or in the slow cooker") are both counted, so it
  starts too early rather than too late.

Tried on 1,093 real recipes while it was written: 7 can't be timed, and 17 of
518 stretches in the oven have no heat in the steps.

## Laying it out

From the last step to the first, each as late as it can be. One cook: hands-on
work never overlaps other hands-on work, and moves earlier instead. Oven, stove
and rests run beside anything.

## Running late

A step is ticked when it is started. Once a start has gone by for more than
three minutes, or a started step will end after the next one is due, the page
gives the earliest time with everything whole, and one tap moves dinner there.
Nothing moves by itself: a tick that was only forgotten isn't a late dinner, and
"It started on time" says so.

## Said on the phone

On a device that gets notifications, with Timers on, each line of the list is
also an alert at its time: "Start Rice Pilaf now", the oven's dial included.
Setting a time turns it on for that meal; "Don't", under the time, turns it
off. A time left over from another day says nothing until it is asked to.

- **The editor has the whole meal.** The page hands it over at each change
  (`dinnerAlerts.ts`, `editor/src/pwa/DinnerPush.tsx`, `PUT /api/push/dinner`),
  and `editor/controller/push/dinners.ts` lays it out again with this same code
  (`common/util/dinnerCalls.ts`), so it works with the app closed and survives a
  restart. Times are by the device's clock.
- **10 min late** moves the meal, and with it everything not started. Nothing is
  shortened. It counts from when the step was due, so a tap seventeen minutes
  late means twenty. The step is said again at its new time.
- **Started** ticks it at the time of the tap and moves nothing. When that puts
  dinner behind, a quiet note says by how much and offers the page's own two
  answers: move dinner, or it started on time.
- Each answer is worked out once however often it is sent. The service worker
  (`public/sw-push.js`) keeps where it leaves the meal for the page
  (`dinner-heard-v1`) and tells the open ones.
- When the editor can't be reached, the alert comes back saying nothing was
  noted; a time set then is handed over once it can be.
- An iPhone shows no buttons on a web app's notifications: a tap opens the plan.
- A line is said once, and again only when its time moves on by five minutes or
  more. Up to ten minutes late after a restart, then not at all.
- A recipe or plan changed afterwards is heard of when the plan is next opened
  on that device.

## One oven

Two dishes in it at once at different heats are named, with their times. The tap
it offers has one of them ready earlier, by an hour at most, since hot food
shouldn't stand about for longer; it is offered only when it ends the clash and
can still be started. 350°F and 180°C are one heat. A dish whose steps give no
heat is said, not guessed. Whether two dishes at one heat both fit is not known.

## What is kept

`dinner-clock` in the app's stored state, by plan and meal: the time, each
dish's own time, the ticks, and which day's meal the alerts are for. On the
device, 31 days; ticks count for 18 hours. The editor keeps a meal it says until
six hours after it is eaten (`<settings>/push/dinners.json`).

## Not built

Switching dishes inside the cook view, each keeping its place.
