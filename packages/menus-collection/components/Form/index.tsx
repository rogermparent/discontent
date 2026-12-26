import { Menu } from "../../controller/types";
import { MenuFormState } from "../../controller/formState";
import type { MenuDestination } from "../../controller/destinations";
import MenuFields from "./fields";

export default function MenuForm({
  menu,
  slug,
  state,
  destinations,
}: {
  menu?: Partial<Menu>;
  slug?: string;
  state: MenuFormState;
  destinations?: readonly MenuDestination[];
}) {
  return (
    <MenuFields
      menu={menu}
      slug={slug}
      state={state}
      destinations={destinations}
    />
  );
}
