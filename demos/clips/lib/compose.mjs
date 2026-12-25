/*
 * Draws a take as a clip: the captured pages in a window, the pointer, the
 * zoom and the captions, thirty frames a second, into an MP4 any phone plays,
 * and a poster picture.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";
import { PAGE, ease } from "./take.mjs";

export const SIZE = { width: 1200, height: 900 };
const FPS = 30;
/** The page as the window shows it (`#view` in `stage.html`). */
const SCALE = 1140 / PAGE.width;
const FADE = 220;
const RING = 420;

/** The last of `list` at or before `time`. */
function latest(list, time) {
  let found = list[0];
  for (const item of list) {
    if (item.at > time) break;
    found = item;
  }
  return found;
}

/** Where a path of timed points is at `time`. */
function along(points, time) {
  const next = points.findIndex(({ at }) => at > time);
  if (next === -1) return points.at(-1);
  if (next === 0) return points[0];
  const [from, to] = [points[next - 1], points[next]];
  const share = ease((time - from.at) / (to.at - from.at));
  return Object.fromEntries(
    Object.keys(to).map((key) => [
      key,
      from[key] + (to[key] - from[key]) * share,
    ]),
  );
}

/** Everything one moment of the clip shows. */
function momentOf(take, time) {
  const frame = latest(take.frames, time);
  const { x, y, zoom } = along(take.camera, time);
  const scale = SCALE * zoom;
  /* Never past the page's edge. */
  const shift = (middle, size) =>
    Math.min(
      0,
      Math.max(
        size * SCALE - size * scale,
        (size * SCALE) / 2 - middle * scale,
      ),
    );
  const view = { x: shift(x, PAGE.width), y: shift(y, PAGE.height), zoom };
  const hand = along(take.pointer, time);
  const pressed = take.presses.findLast((at) => at <= time);
  const press = pressed === undefined ? 1 : (time - pressed) / RING;
  const said = latest(take.captions, time);
  const after = take.captions[take.captions.indexOf(said) + 1];
  const opacity = Math.min(
    1,
    said.at === 0 ? 1 : (time - said.at) / FADE,
    after ? (after.at - time) / FADE : 1,
  );
  const { host, pathname } = new URL(frame.address);
  return {
    file: pathToFileURL(frame.file).href,
    view,
    hand: { x: view.x + hand.x * scale, y: view.y + hand.y * scale },
    press: press < 1 ? press : null,
    words: { text: said.text, opacity },
    address: host + (pathname === "/" ? "" : pathname),
  };
}

export async function compose(browser, take, { name, theme, out }) {
  const page = await browser.newPage({ viewport: SIZE });
  await page.goto(
    pathToFileURL(fileURLToPath(new URL("stage.html", import.meta.url))).href,
  );
  await page.evaluate((dark) => {
    document.documentElement.classList.toggle("dark", dark);
  }, theme === "dark");
  await page.evaluate(() => document.fonts.ready);
  const cdp = await page.context().newCDPSession(page);
  const draw = async (moment, next) => {
    await page.evaluate((state) => window.draw(state), { ...moment, next });
    const { data } = await cdp.send("Page.captureScreenshot", {
      format: "png",
      optimizeForSpeed: true,
    });
    return Buffer.from(data, "base64");
  };

  const clip = join(out, `${name}-${theme}.mp4`);
  const ffmpeg = spawn(
    "ffmpeg",
    [
      ...["-y", "-loglevel", "error"],
      ...["-f", "image2pipe", "-c:v", "png", "-r", String(FPS), "-i", "-"],
      ...["-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p"],
      ...["-color_primaries", "bt709", "-color_trc", "bt709"],
      ...["-colorspace", "bt709", "-color_range", "tv"],
      ...["-c:v", "libx264", "-preset", "slower", "-crf", "24"],
      ...["-tune", "animation", "-movflags", "+faststart", clip],
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  const ended = once(ffmpeg, "exit");
  const count = Math.ceil((take.time / 1000) * FPS);
  let last = "";
  let picture;
  for (let index = 0; index < count; index++) {
    const moment = momentOf(take, (index / FPS) * 1000);
    const said = JSON.stringify(moment);
    if (said !== last) {
      const next = momentOf(take, ((index + 4) / FPS) * 1000).file;
      picture = await draw(moment, next);
      last = said;
    }
    if (!ffmpeg.stdin.write(picture)) await once(ffmpeg.stdin, "drain");
  }
  ffmpeg.stdin.end();
  const [code] = await ended;
  if (code !== 0) throw new Error(`ffmpeg exited ${code}`);

  const still = momentOf(take, take.posterAt);
  const poster = join(out, `${name}-${theme}.jpg`);
  await writeFile(
    poster,
    await sharp(await draw({ ...still, press: null, hand: null }))
      .jpeg({ quality: 84, mozjpeg: true })
      .toBuffer(),
  );
  await page.close();
  return {
    seconds: Number((count / FPS).toFixed(1)),
    bytes: (await stat(clip)).size,
    posterBytes: (await readFile(poster)).length,
  };
}
