/*
 * After `next build`: one copy of the files Next writes the same beside every
 * page.
 *
 * For a link on screen, Next's router asks for three small files beside the
 * page it goes to: the page itself (`…__PAGE__.txt`), the route's shape
 * (`__next._tree.txt`) and the root layout (`__next._index.txt`). The last two
 * are the same for every recipe but for its slug, and at 1,200 recipes they are
 * 2,400 of the 20,000 files Cloudflare Pages takes. So each route keeps one of
 * each in `_shared/`, and a rule in `_redirects`, which Pages (and Netlify)
 * read, answers every page's address with it. Nothing is asked for twice, and
 * no address changes.
 *
 * The shape names the page's slug. In the shared one it is `null`, which
 * Next's router reads as "take it from the address"
 * (`resolveTransportSegment`, its `decode-server-response.js`), and a page's
 * own photo is left out: the page's file names it too.
 *
 * A file that is not the same as the others for any other reason stays, with a
 * rule of its own. Anything this doesn't recognise, as after an update of
 * Next, is left as Next wrote it: more files, and a site that works.
 * `playwright/export/prefetch.spec.ts` holds the router to this.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const SHARED = "_shared";
const TREE = "__next._tree.txt";
const ROOT_LAYOUT = "__next._index.txt";
/** More odd ones than this, and sharing is not what this route needs. */
const MOST_ODD = 25;

/** A route's shape without what is one page's own; undefined: not known. */
export function sharedTree(tree, page) {
  const params = [
    ...tree.matchAll(/"t":"([^"]*)","k":("(?:[^"\\]|\\.)*"|null)/g),
  ];
  if (params.length !== 1) return undefined;
  const [[whole, type, value]] = params;
  if (type !== "d") return undefined;
  try {
    if (decodeURIComponent(JSON.parse(value)) !== decodeURIComponent(page)) {
      return undefined;
    }
  } catch {
    return undefined;
  }
  return tree
    .replace(whole, `"t":"d","k":null`)
    .replace(/^:HL\["[^"]*","image",.*\n/gm, "");
}

const KINDS = [
  { file: TREE, name: "tree", share: sharedTree },
  { file: ROOT_LAYOUT, name: "layout", share: (text) => text },
];

/** Shares what it can in `out`; how many files that saved. */
export function sharePrefetch(out) {
  if (existsSync(join(out, SHARED))) return 0;
  const odd = [];
  const rules = [];
  let saved = 0;
  const folders = (directory) =>
    readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map(({ name }) => name);

  for (const route of folders(out)) {
    if (route.startsWith("_") || route === "image" || route === "uploads") {
      continue;
    }
    for (const { file, name, share } of KINDS) {
      const byText = new Map();
      for (const page of folders(join(out, route))) {
        const path = join(out, route, page, file);
        if (!existsSync(path)) continue;
        const text = share(readFileSync(path, "utf8"), page);
        if (text === undefined) byText.set(path, [page]);
        else byText.set(text, [...(byText.get(text) ?? []), page]);
      }
      const [most, ...others] = [...byText].sort(
        (a, b) => b[1].length - a[1].length,
      );
      const own = others.flatMap(([, pages]) => pages);
      if (!most || most[1].length < 3 || own.length > MOST_ODD) continue;

      mkdirSync(join(out, SHARED), { recursive: true });
      const shared = `${SHARED}/${route}.${name}.txt`;
      writeFileSync(join(out, shared), most[0]);
      for (const page of most[1]) rmSync(join(out, route, page, file));
      own.forEach((page, index) => {
        const moved = `${SHARED}/${route}.${name}.${index}.txt`;
        renameSync(join(out, route, page, file), join(out, moved));
        odd.push(`/${route}/${encodeURIComponent(page)}/${file} /${moved} 200`);
      });
      rules.push(`/${route}/:page/${file} /${shared} 200`);
      saved += most[1].length - 1;
    }
  }
  if (rules.length > 0) {
    appendFileSync(
      join(out, "_redirects"),
      [
        "# Next's prefetch files that are the same for a whole route",
        "# (export/scripts/share-prefetch.mjs).",
        ...odd,
        ...rules,
        "",
      ].join("\n"),
    );
  }
  return saved;
}
