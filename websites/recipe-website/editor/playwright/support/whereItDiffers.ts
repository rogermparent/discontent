import { test } from "@playwright/test";
import sharp from "sharp";

/** Temporary: says in numbers where a picture differs, and by what shift. */
export async function whereItDiffers(name: string): Promise<void> {
  const files = test.info().attachments.filter((a) => a.path);
  const last = (end: string) =>
    files.filter((a) => a.name.endsWith(end)).at(-1)?.path;
  const [a, b] = [last("-expected.png"), last("-actual.png")];
  if (!a || !b) return console.log(`WHERE ${name}: no files`);
  const raw = (path: string) =>
    sharp(path).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const [x, y] = [await raw(a), await raw(b)];
  const { width: W, height: H } = x.info;
  if (W !== y.info.width || H !== y.info.height)
    return console.log(`WHERE ${name}: sizes differ`);
  const far = (i: number, j: number) =>
    Math.max(
      Math.abs(x.data[i] - y.data[j]),
      Math.abs(x.data[i + 1] - y.data[j + 1]),
      Math.abs(x.data[i + 2] - y.data[j + 2]),
    );
  const seen = new Uint8Array(W * H);
  const off = (p: number) => far(p * 3, p * 3) > 24;
  const out: string[] = [];
  const R = 9;
  for (let p = 0; p < W * H; p++) {
    if (seen[p] || !off(p)) continue;
    const box = [W, H, 0, 0];
    let count = 0;
    const todo = [p];
    seen[p] = 1;
    while (todo.length) {
      const q = todo.pop()!;
      const [qx, qy] = [q % W, Math.floor(q / W)];
      count++;
      box[0] = Math.min(box[0], qx);
      box[1] = Math.min(box[1], qy);
      box[2] = Math.max(box[2], qx);
      box[3] = Math.max(box[3], qy);
      for (let v = Math.max(0, qy - R); v <= Math.min(H - 1, qy + R); v++)
        for (let u = Math.max(0, qx - R); u <= Math.min(W - 1, qx + R); u++) {
          const n = v * W + u;
          if (!seen[n] && off(n)) {
            seen[n] = 1;
            todo.push(n);
          }
        }
    }
    let best = [Infinity, 0, 0];
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        let sum = 0;
        for (let v = box[1]; v <= box[3]; v++)
          for (let u = box[0]; u <= box[2]; u++) {
            const [su, sv] = [u - dx, v - dy];
            if (su < 0 || sv < 0 || su >= W || sv >= H) continue;
            if (far((sv * W + su) * 3, (v * W + u) * 3) > 24) sum++;
          }
        if (sum < best[0]) best = [sum, dx, dy];
      }
    out.push(
      `x${box[0]}-${box[2]} y${box[1]}-${box[3]} n${count} shift(${best[1]},${best[2]}) leaves ${best[0]}`,
    );
  }
  console.log(`WHERE ${name}: ${out.join(" | ")}`);
}
