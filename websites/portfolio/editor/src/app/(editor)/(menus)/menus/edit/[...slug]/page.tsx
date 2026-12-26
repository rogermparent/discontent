import getMenuBySlug from "@discontent/menus-collection/controller/data/read";
import { EarlierVersions } from "@discontent/component-library/components/History/EarlierVersions";
import { portfolioHistoryKinds } from "../../../../../../../controller/history";
import EditForm from "./form";
import { deleteMenu } from "../../../../../../../controller/actions/menus";
import { getMenuDestinations } from "../../../../../../../controller/menuDestinations";
import { auth, redirectToLogin } from "@/auth";
import { ConfirmDeleteButton } from "@discontent/component-library/components/ConfirmDelete";

async function maybeGetMenu(slug: string) {
  try {
    const menu = await getMenuBySlug(slug);
    return menu;
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      return undefined;
    }
    throw e;
  }
}

export default async function Menu({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug: slugSegments } = await params;
  const user = await auth();
  if (!user) {
    return redirectToLogin(`/menus/edit/${slugSegments.join("/")}`);
  }
  const slug = slugSegments.join("/");
  const deleteThisMenu = deleteMenu.bind(null, slug);
  const [menu, destinations] = await Promise.all([
    maybeGetMenu(slug),
    getMenuDestinations(),
  ]);

  return (
    <main className="flex flex-col items-center px-2 grow max-w-xl w-full h-full">
      <h1 className="text-2xl font-bold my-2">Editing Menu: {slug}</h1>
      <EarlierVersions
        kinds={portfolioHistoryKinds}
        item={{ kind: "menu", slug }}
      />
      {slug === "header" && (
        <p className="mb-2 text-sm text-muted-foreground">
          Children are saved with the menu. The site’s header shows only the top
          level for now.
        </p>
      )}
      <EditForm menu={menu} slug={slug} destinations={destinations} />
      <form id="delete-menu-form" action={deleteThisMenu} />
      <ConfirmDeleteButton
        formId="delete-menu-form"
        itemLabel="menu"
        description="The navigation this menu provides disappears from every page."
      />
    </main>
  );
}
