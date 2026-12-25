/*
 * One take: a page driven by a script, captured against a clock of its own.
 *
 * The clip's time is not the machine's. A script says how long a move, a
 * scroll or a wait lasts in the clip, and the page is captured once per step,
 * at twice its size. So the pace is steady however slow the machine is, a long
 * build can be told in five seconds, and nothing is dropped. The pointer, the
 * zoom and the captions are only noted here; `compose.mjs` draws them.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** The page being filmed. Taller than 600, so the editor keeps its bars pinned. */
export const PAGE = { width: 980, height: 606 };
const STEP = 1000 / 30;

/** Slow at both ends. */
export const ease = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Take {
  time = 0;
  frames = [];
  pointer = [{ at: 0, x: PAGE.width * 0.72, y: PAGE.height * 0.8 }];
  presses = [];
  camera = [{ at: 0, x: PAGE.width / 2, y: PAGE.height / 2, zoom: 1 }];
  captions = [];
  posterAt = 0;

  static async start(page, directory) {
    const take = new Take();
    take.page = page;
    take.directory = directory;
    await mkdir(directory, { recursive: true });
    take.cdp = await page.context().newCDPSession(page);
    return take;
  }

  async #capture() {
    const { data } = await this.cdp.send("Page.captureScreenshot", {
      format: "jpeg",
      quality: 95,
      optimizeForSpeed: true,
    });
    return data;
  }

  /** Keeps a capture as what the page shows from `at` on. */
  async #keep(data, at, address = this.page.url()) {
    const last = this.frames.at(-1);
    if (last?.data === data && last.address === address) return;
    const file = join(this.directory, `${this.frames.length}.jpg`);
    await writeFile(file, Buffer.from(data, "base64"));
    this.frames.push({ at, file, address, data });
  }

  async shot() {
    await this.#keep(await this.#capture(), this.time);
  }

  /** Holds still for `ms`, showing whatever the page has settled on. */
  async hold(ms) {
    await sleep(120);
    await this.shot();
    this.time += ms;
  }

  /** Captures while `work` runs, told in `ms` whatever it really took. */
  async during(work, ms) {
    const captures = [];
    const began = Date.now();
    let running = true;
    const done = Promise.resolve(work()).finally(() => {
      running = false;
    });
    done.catch(() => undefined);
    do {
      captures.push([
        Date.now() - began,
        this.page.url(),
        await this.#capture(),
      ]);
      await sleep(40);
    } while (running);
    await done;
    const took = Date.now() - began;
    for (const [at, address, data] of captures) {
      await this.#keep(data, this.time + (at / took) * ms, address);
    }
    this.time += ms;
    await sleep(150);
    await this.shot();
    return took;
  }

  /**
   * Cuts to what `work` opens, `ms` after the press that opened it: no half
   * drawn page in between. The view starts over at `zoom`.
   */
  async cut(work, { ms = 350, zoom = 1 } = {}) {
    await work();
    this.time += ms;
    await this.look({ x: PAGE.width / 2, y: 0 }, zoom, { ms: 0 });
    await sleep(150);
    await this.shot();
  }

  caption(text, at = this.time) {
    this.captions.push({ at, text });
  }

  /** The poster shows this moment. */
  poster() {
    this.posterAt = this.time;
  }

  async #middle(target) {
    if (!target.boundingBox) return target;
    const box = await target.boundingBox();
    if (!box) throw new Error(`Nothing to point at: ${target}`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
  }

  /**
   * Eases the view to `zoom` around `target`, while the script goes on.
   * `start` keeps the target's left end in view, where its words begin.
   */
  async look(target, zoom, { ms = 700, start = false, dy = 0 } = {}) {
    const {
      x: middle,
      y,
      box,
    } = target
      ? await this.#middle(target)
      : { x: PAGE.width / 2, y: PAGE.height / 2 };
    const x = start ? box.x - 44 + PAGE.width / zoom / 2 : middle;
    this.camera.push({ ...this.camera.at(-1), at: this.time });
    /* Never past the page's edge. */
    const within = (at, size) =>
      Math.min(size - size / zoom / 2, Math.max(size / zoom / 2, at));
    this.camera.push({
      at: this.time + ms,
      x: within(x, PAGE.width),
      y: within(y + dy, PAGE.height),
      zoom,
    });
  }

  async point(target, { ms = 600, dx = 0, dy = 0 } = {}) {
    const { x, y } = await this.#middle(target);
    const from = this.pointer.at(-1);
    this.pointer.push({ ...from, at: this.time });
    this.time += ms;
    this.pointer.push({ at: this.time, x: x + dx, y: y + dy });
    await this.page.mouse.move(x + dx, y + dy);
    await sleep(60);
    await this.shot();
  }

  /** Points at `target` and presses it. */
  async press(target, options) {
    await this.point(target, options);
    this.time += 120;
    this.presses.push(this.time);
    const { x, y } = this.pointer.at(-1);
    await this.page.mouse.click(x, y);
    this.time += 90;
  }

  /** Types into whatever has the focus, `pace` ms a letter. */
  async type(text, pace = 55) {
    for (const letter of text) {
      await this.page.keyboard.type(letter);
      await this.shot();
      this.time += pace;
    }
  }

  /** Puts `text` in at once, as a paste does. */
  async paste(text) {
    await this.page.keyboard.insertText(text);
    await this.hold(200);
  }

  /** Scrolls the page, or `box`, so its top is at `to`. */
  async scroll(to, { ms = 900, box } = {}) {
    const from = box
      ? await box.evaluate((element) => element.scrollTop)
      : await this.page.evaluate(() => window.scrollY);
    const steps = Math.round(ms / STEP);
    for (let step = 1; step <= steps; step++) {
      const top = Math.round(from + (to - from) * ease(step / steps));
      if (box) {
        await box.evaluate((element, y) => {
          element.scrollTop = y;
        }, top);
      } else {
        await this.page.evaluate(
          (y) => window.scrollTo({ top: y, behavior: "instant" }),
          top,
        );
      }
      await this.shot();
      this.time += STEP;
    }
  }

  /** Scrolls the page until `target` is `from` pixels under the top. */
  async scrollTo(target, { from = 150, ...options } = {}) {
    const top = await target.evaluate(
      (element) => element.getBoundingClientRect().top + window.scrollY,
    );
    const most = await this.page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    await this.scroll(Math.max(0, Math.min(most, top - from)), options);
  }
}
