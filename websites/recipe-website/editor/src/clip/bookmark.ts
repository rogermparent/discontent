/**
 * The "Save recipe" bookmark: a small script that runs on the page a person
 * has open, when they press it.
 *
 * It opens the editor's `/new-recipe/clip` in a new tab, waits for that tab
 * to say it is there, and hands it the page as it stands. Everything that
 * reads the page is on the editor's side, so the bookmark never needs making
 * again. It fetches nothing, signs in nowhere and holds nothing secret: the
 * site it runs on can read it, and learns only the editor's address.
 *
 * The page goes to the editor's address alone (`postMessage`'s target), so
 * a tab that has gone somewhere else since gets nothing. A site can keep the
 * tabs it opens apart from it (`Cross-Origin-Opener-Policy`): the new tab
 * then reads as closed, and the bookmark offers to copy the page instead, to
 * paste on the editor's.
 *
 * Kept as text, not a function's `toString()`: a build would rename and
 * wrap it. `test/clip.test.ts` runs it.
 */
import { CLIP_KIND, CLIP_PATH, CLIP_READY } from "./message";

/** How long the bookmark waits for the editor: time to sign in. */
const WAIT_MS = 10 * 60 * 1000;

/** The script, for an editor at `origin` ("https://recipes.example"). */
export function clipScript(origin: string): string {
  const { origin: editor, protocol } = new URL(origin);
  if (protocol !== "http:" && protocol !== "https:") {
    throw new Error(`Not a web address: ${origin}`);
  }
  const text = (value: string) => JSON.stringify(value);
  return `
(function(){
var d=document,E=${text(editor)},P=${text(CLIP_PATH)};
if(location.origin===E){alert("Open a recipe on its own site first, then press this.");return;}
var page=function(){return{kind:${text(CLIP_KIND)},url:location.href,html:d.documentElement.outerHTML};};
var w=window.open(E+P,"_blank"),met=false,start=Date.now();
var hear=function(e){
if(!w||e.source!==w||e.origin!==E||!e.data||e.data.kind!==${text(CLIP_READY)})return;
met=true;
w.postMessage(page(),E);
};
var offer=function(){
var s=JSON.stringify(page()),b=d.createElement("div"),t=d.createElement("p"),c=d.createElement("button"),x=d.createElement("button");
b.style.cssText="all:initial;position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:320px;padding:16px;background:#fff;color:#111;border:1px solid #666;border-radius:8px;font:16px/1.4 system-ui,sans-serif";
t.textContent="This site keeps its tabs apart. Copy the page here, then paste it at "+E+P;
c.textContent="Copy this page";
x.textContent="Close";
var done=function(){t.textContent="Copied. Now paste it at "+E+P;c.remove();};
var old=function(){
var a=d.createElement("textarea");a.value=s;b.append(a);a.select();
var ok=d.execCommand("copy");a.remove();
if(ok)done();else t.textContent="This site doesn't allow copying from here.";
};
c.onclick=function(){if(navigator.clipboard)navigator.clipboard.writeText(s).then(done,old);else old();};
x.onclick=function(){b.remove();};
b.append(t,c," ",x);
d.body.append(b);
};
window.addEventListener("message",hear);
var tick=setInterval(function(){
if(met){clearInterval(tick);return;}
if(!w||w.closed||Date.now()-start>${WAIT_MS}){
clearInterval(tick);window.removeEventListener("message",hear);
if(!w||w.closed)offer();
}
},700);
})();`
    .trim()
    .replaceAll("\n", "");
}

/** The bookmark's address: what is dragged or copied into the browser. */
export function bookmarkAddress(origin: string): string {
  return `javascript:${encodeURIComponent(clipScript(origin))}`;
}
