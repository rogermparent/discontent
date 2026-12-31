# Citations and credits in a page

> **Durable doc**: how an article cites its sources and credits the people who
> helped, why it is written this way, and what was left for later.

A page's text can say where a claim comes from. Mark the claim, and describe the
source once, on lines of its own:

```markdown
The lighthouse was first lit in 1874.[^gull-point] The keepers left in 1986.[^keepers] It has run by itself since.[^gull-point]

[^gull-point]:
    Gull Point lighthouse
    by: Harbour Trust
    url: https://example.org/gull-point
    published: 2024-03-02
    read: 2026-12-02
    archive: https://archive.example/gull-point
    quote: “First lit on the longest night of the year.”

[^keepers]:
    The last keepers
    by: Ada Reed
    publisher: Coast Quarterly
    published: 1987
```

The page numbers the marks in the order they come, `[1] [2] [1]`, and lists the
sources after the text in the same order. Each number links to its source, and
each source links back to every place that cites it.

## Writing one

**Cite**, in the Content field's buttons, does all of it: type a title, and
whatever else you know, and it writes the mark at the cursor and the source at
the end. After that the source is in the list under **Cite**, to use again. By
hand:

- **The key** (`gull-point`) is any short name. Capitals don't matter, and a
  space is a dash.
- **Only the title is needed.** `by`, `author` and `publisher` are shown in the
  order you give them.
- **Dates** as `2024-03-02` or `2024-03` are written out. Anything else is shown
  as typed.
- **A source ends at a blank line.** Its lines can come in any order, with or
  without capitals, an indent or a dash in front, and it can stand anywhere in
  the text.
- `[^a]: [Title](https://…)` works too.
- **A heading over the sources**, with nothing else under it, names the list.
  Without one it is called "Sources".

**Preview** shows the page as it will be, and says what is wrong: a mark with no
source (and the one it was probably meant to be), a source nothing cites, an
address that isn't one, a line it doesn't know. You see the same note on the
page itself while signed in. A reader never does: a mark with no source shows to
them as you typed it.

## Credits

Who to credit goes in one box at the end of the page, by the name they go by and
what they did:

```markdown
[^credits]:

Ada Reed: found the 1902 plans
harbour_cat: photographed the lamp
```

The box is closed until a reader opens it, because a name can be one you
wouldn't want on a shared screen. Its line says "Opens a list of names, some of
which may offend", which a screen reader reads out too.

- **It is always closed at first**: on every visit, and on Back as well.
- **While it is closed the names are not displayed at all.** So the browser's
  Find doesn't match them. That matters because a browser opens a closed
  `<details>` by itself when Find, or a link to a phrase, matches words inside.
- **They don't print** unless the reader opened the box first.
- **They are nowhere else**: not in the page's title, its description, the lists
  or the site's search, which hold a page's name alone. `data-nosnippet` asks
  Google not to quote them.
- **They are in the page's HTML**, like any other text. Somebody who reads the
  source, or a program that does, finds them.

The lines run on past blank ones, up to the next heading, source or the end of
the text. So a name isn't left in the open by a blank line, and nothing but
credits belongs between them and the next heading. `[^credit]:`, a missing colon
and an indent all work, for the same reason. The Content field itself, and
**History**, show the names as you typed them.

## Why footnote marks and not a tag

A project's text can hold `<TryIt />`, so `<Cite url="…" />` was the other way.
Footnote marks won because:

- the text is still readable, and GitHub and most Markdown apps number the marks
  and list the sources as well;
- there are no quotation marks to match, which phones turn into curly ones;
- one source serves any number of claims without being repeated;
- the tools that write pages refuse HTML attributes, for good reason
  (`websites/portfolio/editor/controller/curation/markdown.ts`).

## What the page allows

A source is somebody else's words, pasted. So it is plain text: no Markdown and
no HTML in it is read, and only an `http` or `https` address becomes a link. The
tools' check reads a page a second time with its sources out, because a source's
line can be what closes a piece of code.

A page with no sources or credits is drawn exactly as before. Pages that already had
Markdown footnotes get the numbered list in place of the plain one, and
Markdown inside such a footnote now shows as typed.

## Where it is

- `packages/component-library/components/Citations/`: `sources.ts` reads the
  text, `index.tsx` draws it, `CreditsBox.tsx` is the
  closed box, `CiteControls.tsx` and `write.ts` are the button.
  It is in the component library because every site's Tailwind reads that
  folder.
- `PageView` and the page form use it. Recipes, projects and every other text
  don't: they keep `StyledMarkdown`.
- Tests: `test/citations.test.tsx`, and `citations.spec.ts` in the portfolio
  editor's suite.

## Not built: a verdict on a claim

A label such as "Confirmed" or "Unsupported" beside a claim fits the same
reading of the text: `[!confirmed]` before the claim, drawn as a small outlined
word (never colour alone), with an unknown word named in the preview as a
misspelt source is. It is about thirty lines. What it needs first is a decision
that isn't a technical one: which words there are, and what each promises a
reader. Those would be written down once, and each label would link to them.
