import { EditorBookmarks } from "./EditorBookmarks";

/** Saved, with what this device kept for offline reading (64c). */
export default function BookmarksPage() {
  return <EditorBookmarks />;
}

/** U2: `/bookmarks` reads as "Saved" — the URL stays, the label moved. */
export const metadata = { title: "Saved" };
