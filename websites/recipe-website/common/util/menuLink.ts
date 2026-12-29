/**
 * The link behind a drinks menu's QR code: the whole menu is in the part
 * after the `#`, which a browser never sends to the host. So a menu needs no
 * publishing, no account and no server, and nobody but the people who were
 * shown the code can tell it exists.
 *
 *     https://<public site>/menu#t=New+Year's+Eve&d=negroni,gimlet&a=Beer,+wine
 *
 * `t` is its title, `d` the drinks' slugs in order, `a` what else is on
 * offer. A drink the public site doesn't have yet carries its name after a
 * `:`, so a guest still reads something sensible.
 *
 * `components/GuestMenu/menu.js` reads this on the guest's phone, on its own
 * (that page loads nothing of the app). `test/guestMenu.test.ts` holds the
 * two to each other.
 */

export interface MenuDrink {
  slug: string;
  /** Only when the public site can't say it. */
  name?: string;
}

export interface DrinkMenu {
  title: string;
  /** What else is on offer: "Beer, wine, sparkling water". */
  also: string;
  drinks: MenuDrink[];
}

export const EMPTY_MENU: DrinkMenu = { title: "", also: "", drinks: [] };

/** Past this a code gets too fine to scan off a phone's screen. */
export const MENU_DRINK_LIMIT = 30;
export const MENU_TITLE_LIMIT = 60;
export const MENU_ALSO_LIMIT = 140;
const NAME_LIMIT = 80;

/** Where the guest's page is on the public site. */
export const MENU_PATH = "/menu";
/** Where the public site keeps what a menu says about one drink. */
export const menuDrinkPath = (slug: string) => `/menu/drink/${slug}.json`;

const SLUG = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/i;

/** `encodeURIComponent`, less what a fragment may hold as it is. */
function encode(text: string): string {
  return encodeURIComponent(text)
    .replace(/%20/g, "+")
    .replace(/%(?:2C|3A|2F|40|24)/g, decodeURIComponent);
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, " "));
  } catch {
    return "";
  }
}

const tidy = (text: string, limit: number) =>
  text.replace(/\s+/g, " ").trim().slice(0, limit).trim();

/** The part after the `#`; "" for a menu with nothing on it. */
export function menuHash({ title, also, drinks }: DrinkMenu): string {
  const parts: string[] = [];
  const shownTitle = tidy(title, MENU_TITLE_LIMIT);
  const shownAlso = tidy(also, MENU_ALSO_LIMIT);
  if (shownTitle) parts.push(`t=${encode(shownTitle)}`);
  if (drinks.length > 0) {
    const listed = drinks.map(({ slug, name }) =>
      /* A name's own comma or colon would end it early. */
      name
        ? `${slug}:${encode(tidy(name, NAME_LIMIT)).replace(/,/g, "%2C")}`
        : slug,
    );
    parts.push(`d=${listed.join(",")}`);
  }
  if (shownAlso) parts.push(`a=${encode(shownAlso)}`);
  return parts.join("&");
}

/** A menu from the part after the `#` (with it or without). */
export function readMenuHash(hash: string): DrinkMenu {
  const menu: DrinkMenu = { ...EMPTY_MENU, drinks: [] };
  const seen = new Set<string>();
  for (const part of hash.replace(/^#/, "").split("&")) {
    const at = part.indexOf("=");
    const key = part.slice(0, Math.max(at, 0));
    const value = part.slice(at + 1);
    if (key === "t") menu.title = tidy(decode(value), MENU_TITLE_LIMIT);
    else if (key === "a") menu.also = tidy(decode(value), MENU_ALSO_LIMIT);
    else if (key === "d") {
      /* Some apps percent-encode a link's commas and colons on the way. */
      for (const each of value.replace(/%3A/gi, ":").split(/,/)) {
        const colon = each.indexOf(":");
        const slug = decode(colon < 0 ? each : each.slice(0, colon));
        const name =
          colon < 0 ? "" : tidy(decode(each.slice(colon + 1)), NAME_LIMIT);
        if (!SLUG.test(slug) || seen.has(slug)) continue;
        if (menu.drinks.length >= MENU_DRINK_LIMIT) break;
        seen.add(slug);
        menu.drinks.push(name ? { slug, name } : { slug });
      }
    }
  }
  return menu;
}

/** The whole link, on the public site at `address`. */
export function menuUrl(address: string, menu: DrinkMenu): string {
  return `${address.replace(/\/+$/, "")}${MENU_PATH}#${menuHash(menu)}`;
}
