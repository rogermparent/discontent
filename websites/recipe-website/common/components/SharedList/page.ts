import type { Theme } from "@discontent/component-library/theming";
import { LIST_SCRIPT } from "../../util/listLink";
import { themeCss } from "../GuestMenu/page";

/**
 * The page a shared list opens: the public site's `/list`.
 *
 * Written out here rather than made as a page of the app, as the guests' menu
 * is (`GuestMenu/page.ts`): whoever is sent a list gets the list, and not the
 * site's masthead, its tabs or its service worker. It has no link to anywhere.
 *
 * The list is in the link itself, so this file is the same for every list. The
 * policy lets it run only its own script and send nothing anywhere: a link
 * someone else made can do no more than show words.
 */
const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const STYLE = `
*{box-sizing:border-box}
[hidden]{display:none!important}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--page);color:var(--ink);font:17px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-tap-highlight-color:transparent}
main{max-width:34rem;margin:0 auto;padding:calc(1.5rem + env(safe-area-inset-top)) 1.125rem calc(2.5rem + env(safe-area-inset-bottom))}
h1{margin:0;font:600 1.875rem/1.15 ui-serif,"Iowan Old Style","Palatino Linotype",Palatino,Georgia,"Noto Serif",serif;overflow-wrap:anywhere}
h2{margin:1.5rem 0 0;padding:0 0 .4rem;border-bottom:1px solid var(--line);color:var(--soft);font-size:.875rem;font-weight:650;letter-spacing:.04em;text-transform:uppercase;overflow-wrap:anywhere}
.lead{margin:.35rem 0 0;color:var(--soft)}
.warn{margin:1rem 0 0;padding:.7rem .9rem;border:1px solid var(--accent);border-radius:.6rem}
ul{margin:0;padding:0;list-style:none}
li{border-bottom:1px solid var(--line)}
label{display:flex;align-items:center;gap:.9rem;min-height:3.25rem;padding:.55rem 0;cursor:pointer;touch-action:manipulation}
label span{flex:1;min-width:0;overflow-wrap:anywhere}
input{flex:none;width:1.6rem;height:1.6rem;margin:0;accent-color:var(--accent)}
input:checked+span{color:var(--soft);text-decoration:line-through}
input:focus-visible,button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
button{display:block;min-height:2.75rem;margin:1.5rem 0 0;padding:.4rem 1.1rem;border:1px solid var(--line);border-radius:99px;background:none;color:inherit;font:inherit;cursor:pointer;touch-action:manipulation}
.foot{margin:1.5rem 0 0;color:var(--soft);font-size:.9375rem}
`;

export function sharedListPage(theme: Theme | undefined): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<meta name="format-detection" content="telephone=no">
<title>Shopping list</title>
<style>${themeCss(theme)}${STYLE.replace(/\n/g, "")}</style>
<script src="${LIST_SCRIPT}" defer></script>
</head>
<body>
<main>
<h1 id="title">Shopping list</h1>
<p class="lead" id="lead" role="status">One moment…</p>
<noscript><p class="lead">This list needs JavaScript. Ask for it as text instead.</p></noscript>
<p class="warn" id="short" hidden></p>
<div id="list"></div>
<button type="button" id="clear" hidden>Untick everything</button>
<p class="foot" id="foot" hidden>Your ticks stay on this phone. Whoever sent the list doesn’t see them.</p>
</main>
</body>
</html>
`;
}
