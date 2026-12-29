"use client";

import UpdateMenuFields from "@discontent/menus-collection/components/Form/Update";
import { useActionState } from "react";
import { Button } from "@discontent/component-library/components/Button";
import { Menu } from "@discontent/menus-collection/controller/types";
import { MenuFormState } from "@discontent/menus-collection/controller/formState";
import type { MenuDestination } from "@discontent/menus-collection/controller/destinations";
import Link from "next/link";
import { updateMenu } from "../../../../../../../controller/actions/menus";

export default function EditMenuForm({
  menu,
  slug,
  destinations,
}: {
  slug: string;
  menu: Menu | undefined;
  destinations: MenuDestination[];
}) {
  const initialState = { message: "", errors: {} } as MenuFormState;
  const updateThisMenu = updateMenu.bind(null, slug);
  const [state, dispatch] = useActionState(updateThisMenu, initialState);
  return (
    <form
      id="menu-form"
      className="w-full h-full flex flex-col grow"
      action={dispatch}
    >
      <UpdateMenuFields
        menu={menu}
        slug={slug}
        state={state}
        destinations={destinations}
      />
      <div className="flex flex-row flex-nowrap my-1">
        <Button type="submit">Submit</Button>
      </div>
      <div>
        <Link href="/menus">Back to Menus</Link>
      </div>
    </form>
  );
}
