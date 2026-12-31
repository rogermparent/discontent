/**
 * A list of cases from a file: a spreadsheet saved as CSV (or copied as
 * tab-separated text), or JSON. Nothing is saved here. What was understood is
 * shown first, with each row that can't be read and why.
 */
import { caseIdFor, caseSchema, type CaseFields, type Source } from "./cases";
import { findChoice, withChoice, type Choice } from "./settings";

export const COLUMNS = [
  "title",
  "subject",
  "evidence",
  "status",
  "corroborate",
  "looked",
  "sources",
  "notes",
  "article",
] as const;

/** Rows of cells, quoted as spreadsheets quote them. */
export function splitCells(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    rows.push(row);
    row = [];
    cell = "";
  };
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[at + 1] === '"') cell += text[++at];
      else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = "";
    } else if (char === "\n") endRow();
    else if (char !== "\r") cell += char;
  }
  if (quoted)
    throw new Error("A quote is opened in this file and never closed.");
  endRow();
  return rows;
}

const columnName = (name: string) => name.trim().toLowerCase();

function tableRows(text: string): Record<string, unknown>[] {
  const firstLine = text.split("\n", 1)[0];
  const separator =
    [",", "\t", ";"].find((one) => firstLine.includes(one)) ?? ",";
  const [head = [], ...rows] = splitCells(text, separator);
  const names = head.map(columnName);
  return rows.map((cells) =>
    Object.fromEntries(names.map((name, at) => [name, cells[at] ?? ""])),
  );
}

function jsonRows(text: string): Record<string, unknown>[] {
  const rows: unknown = JSON.parse(text);
  if (
    !Array.isArray(rows) ||
    rows.some((row) => !row || typeof row !== "object" || Array.isArray(row))
  ) {
    throw new Error("The JSON has to be a list of cases: [{…}, {…}].");
  }
  return rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([name, value]) => [columnName(name), value]),
    ),
  );
}

/** "A title | https://… | https://archive…": the first link, then its copy. */
function readSource(line: string): Source {
  const [url = "", archive = ""] = line.match(/https?:\/\/[^\s|]+/gi) ?? [];
  const title = line
    .replace(url, "")
    .replace(archive, "")
    .replace(/[\s|]+/g, " ")
    .trim();
  return { title, url, archive };
}

const readSources = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map((one) => (typeof one === "string" ? readSource(one) : one))
    : String(value ?? "")
        .split("\n")
        .filter((line) => line.trim())
        .map(readSource);

const readList = (value: unknown): string[] =>
  (Array.isArray(value) ? value : String(value ?? "").split(/[;,\n]/))
    .map((one) => String(one).trim())
    .filter(Boolean);

export interface ReadRows {
  /** The ones to add. */
  cases: CaseFields[];
  /** Titles left out because there is a case of that name, here or above. */
  already: string[];
  problems: { row: number; title: string; problem: string }[];
  /** Columns that mean nothing here, so nothing in them is read. */
  unknownColumns: string[];
  /** The settings' choices, with those the file has and they hadn't. */
  evidence: Choice[];
  statuses: Choice[];
  newChoices: string[];
}

export function readRows(
  text: string,
  {
    evidence,
    statuses,
    existing,
  }: {
    evidence: Choice[];
    statuses: Choice[];
    /** The titles there are cases of. */
    existing: readonly string[];
  },
): ReadRows {
  const body = text.replace(/^\uFEFF/, "").trim();
  const rows = body.startsWith("[") ? jsonRows(body) : tableRows(body);
  const columns = new Set(rows.flatMap((row) => Object.keys(row)));
  if (rows.length > 0 && !columns.has("title")) {
    throw new Error('The file needs a column called "title".');
  }
  const read: ReadRows = {
    cases: [],
    already: [],
    problems: [],
    unknownColumns: [...columns].filter(
      (name) => name && !(COLUMNS as readonly string[]).includes(name),
    ),
    evidence,
    statuses,
    newChoices: [],
  };
  const choose = (list: "evidence" | "statuses", label: string) => {
    if (!findChoice(read[list], label)) read.newChoices.push(label);
    read[list] = withChoice(read[list], label);
    return findChoice(read[list], label)!.id;
  };
  const titles = new Set(existing.map(caseIdFor));
  rows.forEach((row, at) => {
    if (Object.values(row).every((value) => value === "")) return;
    const title = String(row.title ?? "").trim();
    const parsed = caseSchema.safeParse({
      ...Object.fromEntries(
        COLUMNS.map((name) => [name, String(row[name] ?? "")]),
      ),
      evidence: [],
      sources: readSources(row.sources),
      status: "",
    });
    if (!parsed.success) {
      /* The row as a spreadsheet numbers it, under its headings. */
      const problem = parsed.error.issues[0].message;
      read.problems.push({ row: at + 2, title, problem });
      return;
    }
    if (titles.has(caseIdFor(title))) {
      read.already.push(title);
      return;
    }
    titles.add(caseIdFor(title));
    const status = String(row.status ?? "").trim();
    read.cases.push({
      ...parsed.data,
      evidence: [
        ...new Set(
          readList(row.evidence).map((one) => choose("evidence", one)),
        ),
      ],
      status: status && choose("statuses", status),
    });
  });
  return read;
}
