import { Fragment, type ReactNode } from "react";
import { compiler, RuleType, type MarkdownToJSX } from "markdown-to-jsx/react";
import { CreditsBox } from "./CreditsBox";
import StyledMarkdown, { markdownOverrides } from "../Markdown";
import {
  closestKey,
  keyOf,
  MARK,
  readableDate,
  readSources,
  siteOf,
  type Source,
} from "./sources";

/** A source the text cites, by its number in the list, and how often. */
interface Cited {
  source: Source;
  number: number;
  times: number;
}

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const markId = (key: string, time: number) => `cite-${key}-${time}`;
const sourceId = (key: string) => `source-${key}`;
const to = (id: string) => `#${encodeURIComponent(id)}`;

/**
 * An article's Markdown, with its citations numbered in the order they come and
 * the sources and the credits after it (`sources.ts` has the syntax).
 *
 * A text with neither is drawn by `StyledMarkdown` alone, as it was before
 * there were citations.
 */
export function CitedMarkdown({
  children,
  showProblems = false,
}: {
  children: string;
  /**
   * Say what is wrong with the citations. For the writer: a reader sees a mark
   * with no source as it was typed.
   */
  showProblems?: boolean;
}) {
  const { body, sources, credits, problems } = readSources(children);
  if (
    sources.size === 0 &&
    credits.length === 0 &&
    !(showProblems && MARK.test(body))
  ) {
    return <StyledMarkdown forceBlock={true}>{children}</StyledMarkdown>;
  }

  const { text, heading } =
    sources.size > 0 ? takeLastHeading(body) : { text: body };
  const { article, cited } = drawArticle(text, sources, problems, showProblems);

  return (
    <>
      {showProblems && problems.length > 0 && <Problems problems={problems} />}
      <div className="markdown-body">{article}</div>
      {cited.length > 0 && (
        <SourceList heading={heading ?? "Sources"} cited={cited} />
      )}
      {credits.length > 0 && <CreditsBox credits={credits} />}
    </>
  );
}

/**
 * The text with its marks numbered, and the sources they cite in that order.
 * Drawn here and not by `<Markdown>`, which React would draw later, so that
 * the marks are counted by the time the list is. Adds to `problems`.
 */
function drawArticle(
  text: string,
  sources: Map<string, Source>,
  problems: string[],
  showProblems: boolean,
): { article: ReactNode; cited: Cited[] } {
  const cited = new Map<string, Cited>();
  const missing = new Set<string>();
  const suggested = new Set<string>();
  /* The marks met inside a link so far: a link can't hold another. */
  let held: ReactNode[] | undefined;

  const cite = (written: string): ReactNode => {
    const key = keyOf(written);
    const source = sources.get(key);
    if (!source) {
      if (!showProblems) return `[^${written}]`;
      if (!missing.has(key)) {
        missing.add(key);
        const close = closestKey(key, sources.keys());
        if (close) suggested.add(close);
        problems.push(
          /^credits?$/.test(key)
            ? `“${written}” is the Credits box, so it can't be cited.`
            : close
              ? `There is no source called “${written}”. Did you mean [^${close}]?`
              : `There is no source called “${written}”. Add a line that starts [^${written}]: and its title.`,
        );
      }
      return (
        <mark className="rounded-sm border border-destructive bg-transparent px-1 text-sm text-destructive">
          [^{written}] has no source
        </mark>
      );
    }
    const found = cited.get(key) ?? {
      source,
      number: cited.size + 1,
      times: 0,
    };
    found.times += 1;
    cited.set(key, found);
    const mark = <CitationMark key={markId(key, found.times)} {...found} />;
    if (!held) return mark;
    held.push(mark);
    return null;
  };

  const renderRule: MarkdownToJSX.Options["renderRule"] = (
    next,
    node,
    _renderChildren,
    state,
  ) => {
    if (node.type === RuleType.link && !held) {
      const marks: ReactNode[] = (held = []);
      try {
        const link = next();
        return marks.length === 0 ? (
          link
        ) : (
          <Fragment key={state.key}>
            {link}
            {marks}
          </Fragment>
        );
      } finally {
        held = undefined;
      }
    }
    if (node.type !== RuleType.text || !MARK.test(node.text)) return next();
    /* The odd pieces are what the brackets held. */
    return (
      <Fragment key={state.key}>
        {node.text.split(MARK).map((piece, index) => (
          <Fragment key={index}>
            {index % 2 === 1 ? cite(piece) : piece}
          </Fragment>
        ))}
      </Fragment>
    );
  };

  const article = compiler(text, {
    overrides: markdownOverrides,
    forceBlock: true,
    forceWrapper: true,
    wrapper: Fragment,
    renderRule,
  });
  for (const key of sources.keys()) {
    if (!cited.has(key) && !suggested.has(key)) {
      problems.push(`Nothing cites [^${key}], so it isn't in the list.`);
    }
  }

  return { article, cited: [...cited.values()] };
}

/**
 * A heading with nothing under it once the sources are out was typed over them:
 * it names the list, which draws it.
 */
function takeLastHeading(body: string): { text: string; heading?: string } {
  const found = /(?:^|\n) {0,3}#{1,6}[ \t]+([^\n]+?)[ \t#]*$/.exec(
    body.trimEnd(),
  );
  return found
    ? { text: body.slice(0, found.index), heading: found[1] }
    : { text: body };
}

function CitationMark({ source, number, times }: Cited) {
  return (
    /* The joiner keeps the number off the start of a line of its own. */
    <sup className="whitespace-nowrap before:content-['\2060']">
      <a
        id={markId(source.key, times)}
        href={to(sourceId(source.key))}
        role="doc-noteref"
        aria-label={`Source ${number}: ${source.title}`}
        /* Room for a thumb around it, out of the line's own height. */
        className={`relative scroll-mt-24 rounded-sm px-px before:absolute before:-inset-x-1 before:-inset-y-3 before:content-[''] ${FOCUS}`}
      >
        [{number}]
      </a>
    </sup>
  );
}

function Problems({ problems }: { problems: string[] }) {
  return (
    <aside
      aria-label="Citations to put right"
      className="my-4 rounded-md border border-destructive p-3 text-sm print:hidden"
    >
      <p className="font-semibold">
        Citations to put right. Only you can see this.
      </p>
      <ul className="mt-1 list-disc pl-5">
        {problems.map((problem) => (
          <li key={problem} className="my-1 wrap-anywhere">
            {problem}
          </li>
        ))}
      </ul>
    </aside>
  );
}

function SourceList({ heading, cited }: { heading: string; cited: Cited[] }) {
  return (
    <section
      role="doc-endnotes"
      aria-labelledby="cited-sources"
      className="mt-10 border-t border-border pt-6"
    >
      <h2 id="cited-sources" className="font-display text-2xl font-semibold">
        {heading}
      </h2>
      <ol className="mt-4 list-decimal space-y-4 pl-7 text-sm leading-relaxed marker:text-muted-foreground">
        {cited.map((entry) => (
          <SourceItem key={entry.source.key} {...entry} />
        ))}
      </ol>
    </section>
  );
}

const LINK = `underline decoration-primary/40 underline-offset-2 hover:text-primary ${FOCUS}`;

/** A link out, with its address written after it on paper. */
function OutLink({
  href,
  label,
  className = "",
  children,
}: {
  href: string;
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        className={`${LINK} ${className}`}
      >
        {children}
      </a>
      <span className="hidden break-all print:inline"> ({href})</span>
    </>
  );
}

function SourceItem({ source, number, times }: Cited) {
  const { title, by, url, archive, published, read, quote } = source;
  const about = [
    ...by,
    published && readableDate(published),
    url && siteOf(url),
  ].filter(Boolean);
  return (
    <li
      id={sourceId(source.key)}
      /* Focused by a citation's link, so a screen reader reads on from here. */
      tabIndex={-1}
      className="scroll-mt-24 rounded-sm pl-1 wrap-anywhere outline-none target:bg-muted"
    >
      <p className="text-base font-medium">
        {url ? <OutLink href={url}>{title}</OutLink> : title}
      </p>
      {about.length > 0 && (
        <p className="text-muted-foreground">{about.join(" · ")}</p>
      )}
      {quote && (
        <blockquote className="my-1 border-l-2 border-border pl-3">
          “{quote}”
        </blockquote>
      )}
      <p className="text-muted-foreground">
        {archive && (
          <span className="mr-4">
            <OutLink href={archive} label={`Archived copy of ${title}`}>
              Archived copy
            </OutLink>
          </span>
        )}
        {read && <span className="mr-4">Read {readableDate(read)}</span>}
        <span className="inline-block print:hidden">
          {times === 1 ? (
            <BackLink
              source={source}
              time={1}
              label={`Back to the text at source ${number}`}
            >
              Back to the text
            </BackLink>
          ) : (
            <>
              Back to the text:{" "}
              {Array.from({ length: times }, (_, index) => (
                <BackLink
                  key={index}
                  source={source}
                  time={index + 1}
                  label={`${index + 1}: back to the text at source ${number}, place ${index + 1} of ${times}`}
                >
                  {index + 1}
                </BackLink>
              ))}
            </>
          )}
        </span>
      </p>
    </li>
  );
}

function BackLink({
  source,
  time,
  label,
  children,
}: {
  source: Source;
  time: number;
  label: string;
  children: ReactNode;
}) {
  return (
    <a
      href={to(markId(source.key, time))}
      role="doc-backlink"
      aria-label={label}
      className={`inline-block min-w-6 py-1.5 text-center pointer-coarse:min-w-11 pointer-coarse:py-3 ${LINK}`}
    >
      {children}
    </a>
  );
}
