# Demo clips

Four short, silent clips of making a site with Discontent, filmed from the real
apps on sample content:

| Clip      | Shows                                                               |
| --------- | ------------------------------------------------------------------- |
| `import`  | Paste a recipe's link, fix a line, add one, save it, see its page   |
| `post`    | Write a post on the [sample blog](../blog), publish it, see it lead |
| `build`   | Press Build, and open the static site it makes                      |
| `publish` | Press Deploy, and open what the host received                       |

Each comes in light and dark, as an MP4 with a poster picture. `clips.json`
says what is in each one, its captions and its size.

## Recording them again

On GitHub: **Actions › Demo clips › Run workflow**. It runs only when started
that way; the clips are the run's `demo-clips` artifact.

On a machine with Playwright's Chromium and ffmpeg, in a **fresh checkout** (it
refuses one with real content), able to listen on port 80, and with
`127.0.0.1 sunday-baking.example` in `/etc/hosts`:

```
pnpm --filter discontent-demo-clips record --only import --theme light
```

## What is real

- The recipe editor, its import, its Build and its Deploy, `wrangler` included.
- The page that is imported is ours (`sample/bakingPage.mjs`), on a name that
  exists only here.
- **Deploy goes to a stand-in** (`stand-in/`): enough of Cloudflare Pages' API,
  on this machine, to take the files and serve them back. Nothing leaves the
  machine, and the clip's caption says so.
- The clock isn't. Waits are shortened, a build above all: `lib/take.mjs`.

## Showing them

A clip must not start by itself for someone who asked for less motion, so no
`autoplay` in the markup:

```html
<video
  muted
  loop
  playsinline
  controls
  preload="none"
  poster="import-light.jpg"
  width="1200"
  height="900"
  src="import-light.mp4"
></video>
<script>
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) video.play();
</script>
```

The captions are in the picture, so give the video a label with the clip's
`about` line. Cloudflare Pages answers a request for part of a file with the
whole of it, which Safari may refuse to play; try the clips there first.
