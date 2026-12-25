# See that bit of the video

> **Durable doc**: where each step of a recipe is in its video, how it is
> guessed, and what is left before the cook view can play it.

`pnpm --silent recipes video-times <slug>` guesses where each step is in a
recipe's YouTube or Vimeo video and prints it, with the words each guess rests on
and a link that starts there:

```
focaccia: 7 of 8 steps found in https://www.youtube.com/watch?v=…
read 6 chapters and 214 captions, 9:40 long
  step 1: 0:31  captions (whisk, yeast, flour, salt)  https://…&t=31s
  step 7: 6:20  chapter (bake, golden, oven)  https://…&t=380s
  step 8: not found
```

**Nothing is stored, and no page shows it.** Reading and matching come first, so
the guesses can be held against real videos before a recipe keeps any. The
matching has been tried on written examples only: the machine it was built on
can't reach YouTube.

## How a step is found

By words, with no model:

1. yt-dlp reads the video once: its chapters, and its English captions (what
   the maker wrote, else the automatic ones). It holds the machine's one yt-dlp
   place, like an import, and downloads no video.
2. Each step is held against every 45 seconds of the video. Words they share
   count, a rare one ("rosemary") for more than one said throughout ("dough"),
   and a chapter whose title names the step counts for more.
3. The steps are laid along the video in order, so the whole recipe fits best.
   The butter in step 1 is the first butter, not the ingredient list at the
   start or the one at the end.

A step that fits nowhere well gets no time. A time set by hand
(`<VideoTime time={90}>`) is kept, and the others are laid around it. A video
cut in another order than the recipe loses steps rather than gaining wrong ones,
as far as the words can tell.

Captions are somebody else's words: matched and shown, never followed.

## What is left

1. **A place to keep them:** an optional `at` (seconds) on a step, through
   `types.ts`, both write paths and the edit form. An editor from before it drops
   the field when it saves, so both machines are updated before anything is
   stored.
2. **Setting one right:** watch, and press "This is step 4".
3. **"Show me"** in the cook view and on the step: play from there, stop where
   the next step starts (`View/Instructions`, `View/FocusView`). It needs a
   connection.

## Code

- `common/util/captions.ts`: `json3` and WebVTT as cues. Pure.
- `common/util/stepVideoTimes.ts`: the matching. Pure.
- `editor/controller/videoCaptions.ts`: the one yt-dlp run.
- `editor/controller/curation/videoTimes.ts`, `editor/cli/commands/videoTimes.ts`:
  the proposal and the command.
- `test/stepVideoTimes.test.ts`.
