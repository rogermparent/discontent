import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";
import { ShoppingLists } from "../../shopping/ShoppingLists";

/*
 * 66d2: the reader site's shopping lists, kept in this browser (IndexedDB,
 * localStorage where it can't open). The page itself is static and kept
 * with the service worker's shell, so it opens offline; the lists are read
 * on the device.
 */
export const metadata = {
  title: "Shopping list",
  robots: { index: false },
};

export default function ShoppingPage() {
  return (
    <PageMain className="print-paper">
      <PageSection maxWidth="4xl" grow>
        <PageHeading>Shopping list</PageHeading>
        <div className="mx-2 mb-6">
          <ShoppingLists />
        </div>
      </PageSection>
    </PageMain>
  );
}
