# See that bit of the video

> **Durable doc**: where each step of a recipe is in its video: how it is set,
> shown, kept and guessed, and what has not been tried.

A step with a time has a **Show me** button, on the recipe page, in the cook view
and on the public site. It plays the video in the step's own place, from that
second, and stops once where the next step with a time starts. Again plays it
over; pressing play goes on past the stop.

**Setting them:** Video steps on a recipe with a video opens
`/recipe/<slug>/video-times`. Play the video and press "Starts here" as each step
comes, or type a time like 4:12. "Find the steps for me" fills the empty ones
with the guesses below (YouTube and Vimeo); each says what it rests on until it
is changed, and nothing is kept before Save.

## How they are kept

`Recipe.videoTimes`, one field beside the steps:
`{video, count, steps: [{step, at, of}]}`, seconds in `at`. Saved by
`saveVideoTimes`, one commit ("Set video times: <slug>"), refused when the steps
or the video are not what the page showed.

Not an `at` on each step: an edit form, a line changed, a model's rewrite or an
agent sends steps without one, and each would have to carry it. So each time
remembers its step two ways (`common/util/videoTimes.ts`):

- **by its words** (`of`, a short mark of them), so a step that moves keeps its
  time;
- **by its number**, for a step whose words changed while the number of steps
  stayed the same.

A step that is neither has no time, and another video drops them all. Every write
of a recipe marks them again by its words as they are then (`withVideoTimes`), so
a write path added later must call it. No index reads the field. An editor from
before it keeps it when a recipe is edited there, but marks nothing again.

A time in a step's own words (`<VideoTime time={90}>`) also gives it the button,
where none is set.

## Guessing them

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

The command prints and stores nothing; the page's "Find the steps for me" is the
same reading (`POST /api/recipe/<slug>/video-times`). **Not tried on a real video
yet**, only on written examples: the machines it was built on can't reach
YouTube. Expect it to miss steps, and check what it finds.

### How a step is found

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

- Trying the guesses on real videos.
- A YouTube or Vimeo player stopping at the next step: tested with a video file;
  theirs report the time through the same player, a few times a second.
- The CLI, the HTTP API and the MCP tools can read the field and can't set it.

## Code

- `common/util/videoTimes.ts`, `videoClock.ts`: the field and its times. Pure.
- `common/components/View/StepVideo/`: the button and its player.
- `editor/src/videoTimes/VideoTimesEditor.tsx`: the page where they are set.
- `editor/controller/curation/saveVideoTimes.ts`: the save.
- `common/util/captions.ts`: `json3` and WebVTT as cues. Pure.
- `common/util/stepVideoTimes.ts`: the matching. Pure.
- `editor/controller/videoCaptions.ts`: the one yt-dlp run.
- `editor/controller/curation/videoTimes.ts`, `editor/cli/commands/videoTimes.ts`:
  the proposal and the command.
- `test/stepVideoTimes.test.ts`, `videoTimes.test.ts`, `stepVideo.test.tsx`;
  `playwright/tests/video-times.spec.ts`.
