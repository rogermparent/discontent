"use client";

import { Menu } from "../../controller/types";
import { MenuFormState } from "../../controller/formState";
import type { MenuDestination } from "../../controller/destinations";
import { StaticImageProps } from "@discontent/next-static-image/src";
import { ItemsListInput } from "./Items";

export default function MenuFields({
  menu,
  destinations,
}: {
  menu?: Partial<Menu>;
  slug?: string;
  state: MenuFormState;
  defaultImage?: StaticImageProps;
  destinations?: readonly MenuDestination[];
}) {
  const { items } = menu || {};
  return (
    <>
      <ItemsListInput
        label="Items"
        name="items"
        id="menu-form-items"
        defaultValue={items}
        destinations={destinations}
      />
    </>
  );
}
