import {
  resolveThemeVars,
  WORKING_BENCH,
  type Theme,
} from "@discontent/component-library/theming";
import { oklchToHex } from "@discontent/component-library/theming/contrast";

/**
 * The page a guest's phone opens: the public site's `/menu`, and the bar at
 * home (`docs/drinks-menu.md` › The bar), which takes the order too.
 *
 * It is written out here rather than made as a page of the app, because
 * everything the app's layout brings is something a guest shouldn't get: the
 * masthead and search (ways off the menu), the service worker (which would
 * keep the whole book on their phone), the tabs and the resuming. What they
 * get is this file, its script (`menu.js`, beside this one) and one small
 * file for each drink on the menu. There is no link on it to anywhere.
 *
 * The policy below lets it load only from its own site and run only that
 * script, so nothing in a link someone else made can do more than show words.
 */

const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'unsafe-inline'",
  "img-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** The site's colours as hex: a guest's phone may be too old for `oklch`. */
function colours(theme: Theme, mode: "light" | "dark"): string {
  const vars = resolveThemeVars(theme, mode);
  const line = mode === "dark" ? "rgba(255,255,255,.16)" : "rgba(0,0,0,.14)";
  return (
    Object.entries({
      page: "--background",
      ink: "--foreground",
      card: "--card",
      soft: "--muted-foreground",
      accent: "--primary",
      "on-accent": "--primary-foreground",
    })
      .map(([name, token]) => `--${name}:${oklchToHex(vars[token])};`)
      .join("") + `--line:${line};color-scheme:${mode};`
  );
}

/** The site's colours for a page written out by hand (`SharedList` too). */
export function themeCss(theme: Theme | undefined): string {
  const base = theme ?? WORKING_BENCH;
  const mode = theme?.defaultMode ?? "dark";
  if (mode !== "system") return `:root{${colours(base, mode)}}`;
  return (
    `:root{${colours(base, "light")}}` +
    `@media (prefers-color-scheme:dark){:root{${colours(base, "dark")}}}`
  );
}

const STYLE = `
*{box-sizing:border-box}
[hidden]{display:none!important}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--page);color:var(--ink);font:17px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-tap-highlight-color:transparent}
main{max-width:34rem;margin:0 auto;padding:calc(2rem + env(safe-area-inset-top)) 1.125rem 8rem}
h1,h2,.name{font-family:ui-serif,"Iowan Old Style","Palatino Linotype",Palatino,Georgia,"Noto Serif",serif;font-weight:600;letter-spacing:-.005em}
h1{margin:0;text-align:center;font-size:2.125rem;line-height:1.12;overflow-wrap:anywhere}
.rule{width:3.5rem;height:3px;margin:1rem auto 0;border:0;border-radius:2px;background:var(--accent)}
.lead{margin:.9rem 0 0;text-align:center;color:var(--soft)}
.filter{display:block;margin:1.25rem auto 0}
button{font:inherit;color:inherit;cursor:pointer;touch-action:manipulation}
button:focus-visible,input:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.pill{min-height:2.75rem;padding:.4rem 1.1rem;border:1px solid var(--line);border-radius:99px;background:none}
.pill[aria-pressed=true]{border-color:var(--accent);background:var(--accent);color:var(--on-accent)}
ul{margin:1.5rem 0 0;padding:0;list-style:none}
.drink{display:flex;gap:.9rem;padding:1.05rem 0;border-top:1px solid var(--line)}
.photo{flex:none;width:5rem;height:5rem;border-radius:.6rem;object-fit:cover;background:var(--card)}
.about{flex:1;min-width:0}
.name{margin:0;font-size:1.3rem;line-height:1.2;overflow-wrap:anywhere}
.zero{display:inline-block;margin:.35rem 0 0;padding:.05rem .55rem;border:1px solid var(--accent);border-radius:99px;color:var(--accent);font-size:.8125rem;font-weight:600}
.in{margin:.3rem 0 0;line-height:1.4}
.glass{margin:.2rem 0 0;color:var(--soft);font-size:.9375rem}
.count{display:flex;align-items:center;gap:.15rem;margin:.6rem 0 0}
.count button{width:2.75rem;height:2.75rem;border:1px solid var(--line);border-radius:99px;background:var(--card);font-size:1.35rem;line-height:1}
.count output{min-width:2rem;text-align:center;font-weight:600;font-variant-numeric:tabular-nums}
.count .add{width:auto;padding:0 1.1rem;font-size:1rem}
.also{margin:0;padding:1.1rem 0;border-top:1px solid var(--line)}
.also b{display:block}
.care{margin:0;padding:1.1rem 0 0;border-top:1px solid var(--line);color:var(--soft);font-size:.9375rem}
.bar{position:fixed;inset:auto 0 0;padding:.8rem 1.125rem calc(.8rem + env(safe-area-inset-bottom));border-top:1px solid var(--line);background:var(--card)}
.main{display:block;width:100%;max-width:31.75rem;min-height:3.25rem;margin:0 auto;border:0;border-radius:.75rem;background:var(--accent);color:var(--on-accent);font-weight:650;font-size:1.0625rem}
#order{min-height:100vh;display:flex;flex-direction:column;padding-bottom:2rem}
#order h2{margin:0;font-size:1.5rem;overflow-wrap:anywhere}
#order ul{margin:1rem 0 1.5rem}
#order li{display:flex;gap:.9rem;padding:.75rem 0;border-top:1px solid var(--line);font-size:1.75rem;line-height:1.2}
#order li b{flex:none;color:var(--accent);font-variant-numeric:tabular-nums}
label{display:block;margin:0 0 1.25rem;color:var(--soft)}
input{display:block;width:100%;min-height:2.9rem;margin:.3rem 0 0;padding:.4rem .8rem;border:1px solid var(--soft);border-radius:.6rem;background:var(--card);color:var(--ink);font:inherit}
#order .pill{width:100%;margin-top:.7rem;min-height:3.25rem;border-radius:.75rem}
#news{margin:.9rem 0 0;padding:.7rem .9rem;border:1px solid var(--line);border-radius:.6rem;text-align:center}
#mine li{display:flex;flex-direction:column;gap:.15rem;margin:0 0 .6rem;padding:.8rem 1rem;border:1px solid var(--line);border-radius:.75rem;background:var(--card)}
#mine .ready{border-color:var(--accent);background:var(--accent);color:var(--on-accent)}
#mine .ready b{font-size:1.3rem}
#mine .pill{align-self:flex-start;margin-top:.4rem;border-color:currentColor}
#title{outline:none}
.main:disabled{opacity:.6}
#said{min-height:1.5rem;margin:.6rem 0 0;color:var(--soft);text-align:center}
`;

export function guestMenuPage(
  theme: Theme | undefined,
  /** The bar at home: orders are sent there, and this says when they're ready. */
  { bar = false }: { bar?: boolean } = {},
): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<meta name="format-detection" content="telephone=no">
<title>Drinks</title>
<style>${themeCss(theme)}${STYLE.replace(/\n/g, "")}</style>
<script src="/menu/menu.js" defer></script>
</head>
<body>
<main id="menu"${bar ? " data-bar" : ""}>
<h1 id="title" tabindex="-1">Drinks</h1>
<hr class="rule">
${bar ? '<p id="news" role="status" hidden></p>\n<ul id="mine" aria-label="Your orders" aria-live="polite"></ul>\n' : ""}<p class="lead" id="lead">One moment…</p>
<noscript><p class="lead">This menu needs JavaScript. Ask your host for the list.</p></noscript>
<button type="button" class="pill filter" id="zero" aria-pressed="false" hidden>Only zero-proof</button>
<ul id="drinks"></ul>
<p class="also" id="also" hidden></p>
<p class="care" id="care" hidden>Allergies? Ask your host. Garnishes and optional extras aren’t listed here.</p>
<div class="bar" id="bar" hidden><button type="button" class="main" id="show"></button></div>
</main>
<main id="order" hidden>
<h2 id="order-title" tabindex="-1">I’d like</h2>
<ul id="order-list"></ul>
<label>Your name, if you like<input id="who" autocomplete="given-name" maxlength="40"></label>
<button type="button" class="main" id="send"></button>
<button type="button" class="pill" id="back">Back to the menu</button>
<p id="said" role="status"></p>
</main>
</body>
</html>
`;
}
