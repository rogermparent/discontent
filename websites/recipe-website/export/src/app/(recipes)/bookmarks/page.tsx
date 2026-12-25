import BookmarksPage from "recipe-website-common/components/BookmarksPage";
import { KeptHere } from "../../../pwa/KeptHere";

export default function SavedPage() {
  return (
    <>
      <BookmarksPage />
      <KeptHere />
    </>
  );
}

/** U2: `/bookmarks` reads as "Saved" — the URL stays, the label moved. */
export const metadata = { title: "Saved" };
