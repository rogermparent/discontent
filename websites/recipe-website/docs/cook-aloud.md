# The cook view, read aloud

> **Durable doc**: what the cook view says, whose voice says it, and the big
> buttons that go with it.

**Read aloud** is the speaker beside "Step 2 of 6", with one step on the screen.
On, it is on for today's cooking on this screen (12 hours), in every dish.

- **Each step is said as it comes up**: "Step 2 of 6", its words, then "For this
  step" and what it uses, at the scale on the screen. That is so when it comes
  up from another screen too (`docs/cook-another-screen.md`): the tablet on the
  shelf reads what the phone moves to.
- **The buttons at the foot are a palm wide**: Back, Say again and Done, with the
  step's timers over them (two at most; the words have them all).
- **An alarm quiets it**, and no step is read over one. Say again still is.
- It stops as the cook view closes, with all steps shown, or turned off.

## Nothing listens

There is no "next" or "how much butter" to say. A browser's listening usually
sends the sound of the kitchen to a company, so it was left out on purpose
(Roger, 2026-12-25).

Speaking can leave the device too: some browsers' voices are made online, from
the text. Only a voice **on the device** is used (`localService`, `pickVoice`),
in the page's language. Android, iPhones, Windows and Macs have one. Chrome on
Linux often has none, and then there is no button.

## What is said

`common/util/cookAloud.ts`: "1½ tsp." is "1 and a half teaspoons", "350°F
(175°C)" is "350 degrees", "9x13" is "9 by 13", "25-30" is "25 to 30". A step is
said a sentence at a time: some browsers stop part-way through a long text.

A page may not speak before it is touched, so a cook view that opens with it on
from a link may stay quiet until the first tap.
