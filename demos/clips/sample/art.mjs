/*
 * The sample recipes' pictures, drawn here as SVG: a dish on a cloth, seen
 * from above. No photo, so nothing in a clip is anyone else's.
 */
import sharp from "sharp";

/** Small shapes scattered over a circle, the same way every time. */
function scatter(count, radius, draw) {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, i) => {
    const r = radius * Math.sqrt((i + 0.6) / count);
    const x = 600 + r * Math.cos(i * golden);
    const y = 450 + r * Math.sin(i * golden);
    return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(i * 67) % 360})">${draw(i)}</g>`;
  }).join("");
}

const leaf = (color) =>
  `<path d="M0-26C18-12 18 12 0 26C-18 12-18-12 0-26Z" fill="${color}"/><path d="M0-20V20" stroke="#0003" stroke-width="3"/>`;

const plate = (rim, inside, food) => `
  <circle cx="612" cy="470" r="352" fill="#0002"/>
  <circle cx="600" cy="450" r="350" fill="${rim}"/>
  <circle cx="600" cy="450" r="288" fill="#0001"/>
  <circle cx="600" cy="450" r="280" fill="${inside}"/>${food}`;

const tray = (metal, food) => `
  <rect x="222" y="162" width="780" height="600" rx="46" fill="#0002"/>
  <rect x="210" y="146" width="780" height="600" rx="46" fill="${metal}"/>
  <rect x="244" y="180" width="712" height="532" rx="26" fill="#0002"/>${food}`;

/** Bars cut in a tin, `rows` by `columns`. */
function bars(top, crust, topping) {
  let out = "";
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 4; column++) {
      const x = 262 + column * 171;
      const y = 198 + row * 168;
      out += `<rect x="${x}" y="${y}" width="160" height="157" rx="14" fill="${crust}"/>
        <rect x="${x + 8}" y="${y + 8}" width="144" height="141" rx="10" fill="${top}"/>${topping(x + 80, y + 78, row * 4 + column)}`;
    }
  }
  return out;
}

const DISHES = {
  "lemon-oat-bars": [
    "#dfe9e2",
    tray(
      "#aeb8bd",
      bars(
        "#f7d154",
        "#c98f4e",
        (x, y, i) =>
          `<g transform="translate(${x} ${y}) rotate(${i * 40})">${[
            0, 1, 2, 3, 4,
          ]
            .map(
              (n) =>
                `<ellipse cx="${Math.cos(n * 2.5) * 44}" cy="${Math.sin(n * 2.5) * 42}" rx="13" ry="8" fill="#fbeecb"/>`,
            )
            .join(
              "",
            )}<circle r="22" fill="#fdf3c0"/><circle r="17" fill="#f3b93a"/><path d="M-17 0H17M0-17V17M-12-12L12 12M12-12L-12 12" stroke="#fdf3c0" stroke-width="3"/></g>`,
      ),
    ),
  ],
  "tomato-soup": [
    "#e9ded0",
    plate(
      "#fbf7ef",
      "#d9482b",
      `<path d="M470 380C560 300 700 340 690 440S540 560 520 480S640 420 640 470" fill="none" stroke="#f9e6cf" stroke-width="16" stroke-linecap="round"/>${scatter(7, 210, () => leaf("#4d8b3c"))}`,
    ),
  ],
  "chickpeas-and-peppers": [
    "#d6dfe6",
    tray(
      "#5b6670",
      scatter(
        46,
        250,
        (i) =>
          [
            `<circle r="24" fill="#e2b767"/><circle cx="7" cy="-7" r="6" fill="#f4dba4"/>`,
            `<rect x="-52" y="-13" width="104" height="26" rx="13" fill="#d8402f"/>`,
            `<circle r="24" fill="#dcae5a"/><circle cx="7" cy="-7" r="6" fill="#f4dba4"/>`,
            `<rect x="-48" y="-12" width="96" height="24" rx="12" fill="#efae32"/>`,
            leaf("#5c9447"),
          ][i % 5],
      ),
    ),
  ],
  "pear-overnight-oats": [
    "#e7dcea",
    plate(
      "#7a94a8",
      "#f4ead8",
      `${scatter(60, 262, () => `<ellipse rx="13" ry="8" fill="#e3cfa6"/>`)}${[
        -2, -1, 0, 1, 2,
      ]
        .map(
          (n) =>
            `<g transform="translate(${600 + n * 66} ${450 + Math.abs(n) * 16}) rotate(${n * 12})"><path d="M0-122C34-116 24-58 46-8C70 48 40 92 0 92S-70 48-46-8C-24-58-34-116 0-122Z" fill="#fff8df" stroke="#b7c04f" stroke-width="9"/><circle cy="36" r="8" fill="#8a5a33"/></g>`,
        )
        .join("")}`,
    ),
  ],
  "skillet-cornbread": [
    "#dcd3c6",
    `<rect x="850" y="418" width="330" height="70" rx="35" fill="#2c2f33"/><circle cx="1130" cy="453" r="15" fill="#dcd3c6"/>${plate(
      "#2c2f33",
      "#eebf52",
      `<circle cx="600" cy="450" r="262" fill="#f3cd6b"/><path d="M600 172V728M322 450H878M404 254L796 646M796 254L404 646" stroke="#c98c2d" stroke-width="9"/><rect x="560" y="412" width="80" height="72" rx="10" fill="#fff3c4" transform="rotate(12 600 450)"/>`,
    )}`,
  ],
  "miso-noodle-bowl": [
    "#d8e4df",
    plate(
      "#2f5d62",
      "#d9a566",
      `${[0, 1, 2, 3, 4, 5, 6]
        .map(
          (n) =>
            `<path d="M${370 + n * 14} ${380 + n * 38}C480 ${300 + n * 40} 600 ${500 + n * 30} ${830 - n * 12} ${370 + n * 38}" fill="none" stroke="#f8e3b0" stroke-width="17" stroke-linecap="round"/>`,
        )
        .join(
          "",
        )}<circle cx="505" cy="350" r="76" fill="#fffdf5"/><circle cx="505" cy="350" r="38" fill="#f2a324"/><g transform="translate(720 540)">${leaf("#3f8a4d")}</g><g transform="translate(690 330)">${[0, 1, 2, 3, 4].map((n) => `<circle cx="${(n % 3) * 34 - 30}" cy="${Math.floor(n / 3) * 36}" r="13" fill="none" stroke="#59a04b" stroke-width="8"/>`).join("")}</g>`,
    ),
  ],
};

/** The picture for a sample recipe, as a JPEG. */
export function picture(slug) {
  const [cloth, dish] = DISHES[slug];
  const lines = Array.from(
    { length: 16 },
    (_, i) => `<path d="M${i * 80} 0V900" stroke="#fff5" stroke-width="22"/>`,
  ).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900"><rect width="1200" height="900" fill="${cloth}"/>${lines}${dish}</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
}
