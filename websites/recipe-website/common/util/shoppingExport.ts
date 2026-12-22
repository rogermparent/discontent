/**
 * The list as text to take somewhere else. `formatShoppingText` is the list
 * as the page reads, for an agent or a notes app; these two are for a
 * particular reader:
 *
 * - `lines`: one item per line and nothing else. Another list app makes an
 *   item of every line pasted into it, so there are no headings, bullets,
 *   indented notes or `≈`: what a row says under its name goes in brackets
 *   after it.
 * - `share`: a title, a heading per store and aisle, and a bullet per item,
 *   for a message or a post. The bullets are what keep the lines apart where
 *   Markdown is read (a forum joins plain lines into one paragraph).
 *
 * Ticked rows are left out of both, as they are of the page's own list. What
 * is probably on hand is left out unless asked for: pasted into another app
 * it would be bought.
 *
 * Pure, and safe in the browser.
 */
import type { ShoppingRow, ShoppingView } from "./shoppingView";

export type ShoppingExportFormat = "lines" | "share";

export interface ShoppingExportOptions {
  format: ShoppingExportFormat;
  /** `share`: its first line. */
  title?: string;
  /** Add the "probably on hand" rows (default no). */
  onHand?: boolean;
}

/**
 * A row as one line: "2 cups flour", "granulated sugar (or ¼ cup green
 * sanding sugar)". A row whose only amount could not be read is that line as
 * written, not its bare name with the line again in brackets — unless a rule or
 * a layer renamed it, and the name is the point.
 */
export function shoppingRowLine(row: ShoppingRow): string {
  const raw = row.raw ?? [];
  const asWritten =
    !row.quantity &&
    raw.length === 1 &&
    row.total === 1 &&
    !row.merge &&
    !row.changes?.length;
  const label = asWritten ? raw[0] : row.label;
  const extras = [
    ...(asWritten ? [] : raw),
    ...(row.alternatives ?? []).map((line) => `or ${line}`),
    ...(row.notes ?? []),
    ...(row.optional && !/\boptional\b/i.test(label) ? ["optional"] : []),
  ];
  const line = extras.length > 0 ? `${label} (${extras.join("; ")})` : label;
  return line.replace(/\s+/g, " ").trim();
}

/** How many lines of items the export holds. */
export function shoppingExportCount(
  view: ShoppingView,
  { onHand = false }: Pick<ShoppingExportOptions, "onHand"> = {},
): number {
  return view.counts.remaining + (onHand ? view.onHand.length : 0);
}

/** The list as text in one of the two formats; "" when nothing is on it. */
export function exportShoppingText(
  view: ShoppingView,
  { format, title, onHand = false }: ShoppingExportOptions,
): string {
  if (shoppingExportCount(view, { onHand }) === 0) return "";
  const extra = onHand ? view.onHand : [];

  if (format === "lines") {
    return [
      ...view.stores.flatMap((store) =>
        store.sections.flatMap((section) => section.rows),
      ),
      ...extra,
    ]
      .map((row) => shoppingRowLine(row).replace(/^≈\s*/, ""))
      .join("\n");
  }

  const bullets = (rows: ShoppingRow[]) =>
    rows.map((row) => `- ${shoppingRowLine(row)}`).join("\n");
  const blocks: string[] = title ? [title] : [];
  for (const list of view.stores) {
    if (list.count === 0) continue;
    if (list.store) blocks.push(list.store.name.toUpperCase());
    for (const section of list.sections) {
      if (section.rows.length === 0) continue;
      blocks.push(
        section.label
          ? `${section.label}:\n${bullets(section.rows)}`
          : bullets(section.rows),
      );
    }
  }
  if (extra.length > 0) {
    blocks.push(`Probably at home already:\n${bullets(extra)}`);
  }
  return blocks.join("\n\n");
}
