# Copies of a site, and its whole history

A site's content is a folder of records, and every save is a commit. So a
second copy is a clone, and what a list was last Tuesday is already on disk.
These are the parts that make both usable; `packages/todo-collection` is the
smallest site that uses them all.

## Keeping copies the same

`syncCopies(contentDirectory, { types, author })` (`git/syncCopies.ts`) brings in
what the shared repository has, joins it with what changed here, and sends the
outcome back. No copy is the main one. The shared repository is only where they
meet: a bare one in a folder that both reach, or at a host.

It answers one of three things:

- `synced`, with how much came and went;
- `clash`, with what both sides changed differently. Nothing has moved. Ask a
  person, and call it again with `choices`;
- `unreachable`. The copy carries on, and the next sync does both.

## Joining two of them

`joinCopies` (`git/joinCopies.ts`) does not use git's merge of lines. Two people
who change neighbouring fields of one record have not disagreed, and git says
they have: a tick on one copy and a note on the other is a conflict in the file.
So it takes each record as both sides have it, and as it was before they parted,
and joins it field by field (`content/mergeRecord.ts`). What is left to ask is
one field that both changed, or a record that one deleted and the other changed.

The outcome is one commit with both as its parents, so the history keeps both
sides as they were.

Two things to design for:

- **Name a record by an id**, not by its words, where two copies can add the
  same thing while they are apart. Otherwise both make the same file.
- **Keep order on the record**, not in a list of ids elsewhere. Every move would
  change that one file.

## Lists after a join or in a clone

The lists (indexes) are derived and never committed, so a clone has none.
`freshenIndexes(types, contentDirectory)` (`content/freshenIndexes.ts`) makes
them say what the records say. It costs two small file reads when they already
do, so a site can call it before it draws a page.

## Reading the history

`readTimeline(contentDirectory, types)` (`git/timeline.ts`) reads every save at
once: who, when, which records it changed, and every version of every record.
400 saves of small records take about a tenth of a second and 73 KB. It stops at
the newest 2,000 saves unless told otherwise, and says so (`more`).

`readFilesTimeline(contentDirectory, { folders, keyOf, read, only })` is the same
for JSON files that are no content type, as the recipe site's shopping list is.
`only` leaves out the saves that touched nothing in those folders, so a list
isn't lost among a thousand recipes.

`git/timelineView.ts` is for the browser, and pure:

- `recordsAtSave(timeline)(save)` is every record as it was right after a save;
- `timelineLines(timeline)` puts the saves in the order they happened, with a
  line of its own for each stretch a copy was apart;
- `focusLines(lines, matters)` keeps only the saves one page is about.

`component-library/components/Rewind` draws it: `useRewind(lines)` is where the
page is, and `RewindBar` is the strip.
