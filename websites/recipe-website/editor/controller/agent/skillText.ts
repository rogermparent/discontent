/**
 * The curator skill as the editor's agent reads it (epic 44, E4, 44c).
 *
 * `.claude/skills/recipe-curator/SKILL.md` stays the one source of truth.
 * Its parts that only make sense in Claude Code — `$ARGUMENTS`, the stdio
 * or HTTP MCP server, the CLI fallback — sit between marker comments:
 *
 * ```
 * <!-- claude-code-only -->
 * …
 * <!-- /claude-code-only -->
 * ```
 *
 * and are cut here (`stripClaudeCodeOnly`), with the YAML frontmatter. No
 * second copy of the skill — except the condensed `skill-local.md` beside it
 * (E4, 44e), a local model's whole guide, which the same rule cuts and the
 * same module carries.
 *
 * **Claude's condensed view (53d).** The editor's Claude reads SKILL.md
 * with a second kind of section cut as well:
 *
 * ```
 * <!-- claude-condensed-cut: why -->
 * …
 * <!-- /claude-condensed-cut -->
 * ```
 *
 * — what a tool's own description already says (the model reads every
 * tool's description each turn), what cannot happen inside the editor, and
 * long examples. examples.md (the worked transcripts) is not in the
 * editor's prompt at all any more; Claude Code still reads both files
 * whole. Every hard rule stays: `test/agentSkillText.test.ts` pins each
 * one's key sentence in Claude's prompt.
 *
 * **The Pi image carries it as code** (Ec5): the editor's Docker build
 * context leaves out every `*.md` (`.dockerignore`) and `.claude/` is not
 * the editor's, so the stripped text is generated into
 * `skillText.generated.ts` by `pnpm --filter recipe-editor
 * generate-skill-text` and committed; `test/agentSkillText.test.ts` fails
 * when it is out of date.
 *
 * Pure: no filesystem here, so the test and the script share it.
 */

export const CLAUDE_CODE_ONLY = "claude-code-only";
export const CLAUDE_CODE_ONLY_OPEN = `<!-- ${CLAUDE_CODE_ONLY} -->`;
export const CLAUDE_CODE_ONLY_CLOSE = `<!-- /${CLAUDE_CODE_ONLY} -->`;

/**
 * What Claude's condensed view leaves out of SKILL.md (53d). Its opening
 * marker may say why: `<!-- claude-condensed-cut: the tool says it -->`.
 */
export const CLAUDE_CONDENSED_CUT = "claude-condensed-cut";

/** The skill's files, relative to the repository root. */
export const SKILL_FILES = {
  skill: ".claude/skills/recipe-curator/SKILL.md",
  /** The condensed curator a local model gets instead (44e). */
  local: ".claude/skills/recipe-curator/skill-local.md",
} as const;

/** The generated module, relative to the editor package. */
export const SKILL_MODULE = "controller/agent/skillText.generated.ts";

/** Markdown without its leading YAML frontmatter (`---` … `---`). */
export function withoutFrontmatter(markdown: string): string {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(markdown);
  return match ? markdown.slice(match[0].length) : markdown;
}

/**
 * Markdown with every section between `<!-- name -->` (or `<!-- name: why
 * -->`) and `<!-- /name -->` cut, markers included. An opening marker with
 * no closing one is an error, not a silent cut to the end: a typo must not
 * drop half the skill. Sections do not nest.
 */
export function stripMarked(markdown: string, name: string): string {
  const open = new RegExp(`<!-- ${name}(?::[^>]*)? -->`);
  const close = `<!-- /${name} -->`;
  let out = "";
  let rest = markdown;
  for (;;) {
    const opened = open.exec(rest);
    if (!opened) {
      if (rest.includes(close)) {
        throw new Error(`${close} without <!-- ${name} -->`);
      }
      out += rest;
      break;
    }
    const at = rest.indexOf(close, opened.index + opened[0].length);
    if (at < 0) throw new Error(`<!-- ${name} --> without ${close}`);
    const inner = rest.slice(opened.index + opened[0].length, at);
    if (open.test(inner)) {
      throw new Error(`<!-- ${name} --> inside another, before ${close}`);
    }
    out += rest.slice(0, opened.index);
    rest = rest.slice(at + close.length);
  }
  /* A cut leaves its blank lines behind: at most one blank line in a row. */
  return `${out.replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

/** Markdown with every `claude-code-only` section cut, markers included. */
export function stripClaudeCodeOnly(markdown: string): string {
  return stripMarked(markdown, CLAUDE_CODE_ONLY);
}

/**
 * A skill file with its frontmatter and claude-code-only sections cut: the
 * local guide as a local model reads it, and the base of Claude's view.
 */
export function agentSkillText(markdown: string): string {
  return stripClaudeCodeOnly(withoutFrontmatter(markdown));
}

/** SKILL.md as the editor's Claude reads it (53d): its condensed sections cut too. */
export function claudeSkillText(markdown: string): string {
  return stripMarked(agentSkillText(markdown), CLAUDE_CONDENSED_CUT);
}

/** The generated module's source, from the two files' contents. */
export function renderSkillModule(skill: string, local: string): string {
  return [
    "/*",
    " * GENERATED — do not edit. The curator skill as the editor's agent reads it",
    ` * (epic 44, E4; 53d): ${SKILL_FILES.skill} for Claude, frontmatter,`,
    " * claude-code-only and claude-condensed-cut sections cut, and skill-local.md",
    " * for a local model (`skillText.ts`). Regenerate with",
    " * `pnpm --filter recipe-editor generate-skill-text`;",
    " * test/agentSkillText.test.ts fails while it is out of date.",
    " */",
    "",
    `export const CURATOR_CLAUDE_SKILL_TEXT: string = ${JSON.stringify(claudeSkillText(skill))};`,
    "",
    `export const CURATOR_LOCAL_SKILL_TEXT: string = ${JSON.stringify(agentSkillText(local))};`,
    "",
  ].join("\n");
}
