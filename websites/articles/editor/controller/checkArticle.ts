/**
 * What in an article's text a screen reader would stumble on. Its name is the
 * page's first heading, so the text starts from the second kind, `##`.
 */
export function articleProblems(content: string): string[] {
  const problems: string[] = [];
  let fence: string | undefined;
  let level = 1;
  for (const line of content.split("\n")) {
    const mark = /^\s*(```+|~~~+)/.exec(line)?.[1];
    if (mark) {
      if (!fence) fence = mark[0];
      else if (mark[0] === fence) fence = undefined;
      continue;
    }
    if (fence) continue;
    const heading = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      const next = heading[1].length;
      if (next === 1) {
        problems.push(
          `“${heading[2]}” is a heading like the article's own name. Start it with ##.`,
        );
      } else if (next > level + 1) {
        problems.push(
          `“${heading[2]}” skips a level: use ${"#".repeat(level + 1)} there.`,
        );
      }
      level = next;
    }
    for (const [, address] of line.matchAll(/!\[\s*\]\(([^)\s]+)/g)) {
      problems.push(
        `A picture has no description: put what it shows between the brackets, ![like this](${address}).`,
      );
    }
  }
  return problems;
}
