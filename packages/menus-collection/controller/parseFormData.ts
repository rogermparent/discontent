import { ZodSafeParseResult, z } from "zod";
import parseFormData from "@discontent/cms/forms/parseFormData";

const baseMenuItemSchema = z.object({
  name: z.string(),
  href: z.string(),
});

type MenuItem = z.infer<typeof baseMenuItemSchema> & {
  children?: MenuItem[];
};

const MenuItemSchema: z.ZodType<MenuItem> = baseMenuItemSchema.extend({
  children: z.lazy(() => z.optional(MenuItemSchema.array())),
});

/** Rows added and left empty aren't links; one with items under it stays. */
function withoutBlankRows(items: MenuItem[]): MenuItem[] {
  return items
    .map(({ children, ...item }) => {
      const kept = withoutBlankRows(children ?? []);
      return kept.length > 0 ? { ...item, children: kept } : item;
    })
    .filter(
      (item) => item.name.trim() || item.href.trim() || "children" in item,
    );
}

const MenuSchema = z.object({
  items: z.optional(z.array(MenuItemSchema).transform(withoutBlankRows)),
});

export type ParsedMenuFormData = z.infer<typeof MenuSchema>;

export default function parseMenuFormData(
  formData: FormData,
): ZodSafeParseResult<ParsedMenuFormData> {
  return parseFormData(formData, MenuSchema);
}
