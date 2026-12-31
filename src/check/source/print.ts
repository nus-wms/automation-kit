import type { Extraction, PrintCall } from "./extract.js";
import type { PathVerdict, SourceProblem } from "./judge.js";
import type { ObjectShape, Shape } from "./returns.js";

/** The fields the table of a print form has. */
export interface PrintScope {
  /** Judges a path of the header. */
  path(path: string): PathVerdict;
  /** The codes of the lists; absent when nobody knows them, and then neither they nor their rows are judged. */
  lists?: Set<string>;
  /** Judges a path of a row by the lists the code opens, of which there is at least one the table has. */
  row(lists: string[], path: string): PathVerdict;
}

/** The names `computed` of a layout declares: of the header, of a page, and of the rows of each list. */
export interface ComputedNames {
  header: Set<string>;
  pages: Set<string>;
  rows: Map<string, Set<string>>;
}

type LineProblem = SourceProblem & { line: number };
type Unchecked = { line: number; path: string; reason: string };

const HEADER: PrintCall["kind"][] = ["header", "headerLabel"];
const ROW: PrintCall["kind"][] = ["row", "rowLabel"];

/** The calls of `kinds`, each path once. */
const pathsOf = ({ printCalls }: Extraction, kinds: PrintCall["kind"][]): PrintCall[] => {
  const seen = new Set<string>();
  return printCalls.filter(({ kind, path }) => kinds.includes(kind) && !seen.has(path) && seen.add(path));
};

/** How many fields the code reads; a value and its label are one. */
export const countOfFields = (extraction: Extraction): number =>
  pathsOf(extraction, HEADER).length + pathsOf(extraction, ROW).length;

/** What is wrong with the fields and the lists the code asks `input` for. */
export function printPathProblems(
  extraction: Extraction,
  { path: header, lists: known, row }: PrintScope,
): { problems: LineProblem[]; unchecked: Unchecked[] } {
  const problems: LineProblem[] = [];
  const unchecked: Unchecked[] = [];
  const judged = ({ line, path }: PrintCall, verdict: PathVerdict): void => {
    if ("code" in verdict) problems.push({ line, ...verdict });
    if ("unchecked" in verdict) unchecked.push({ line, path, reason: verdict.unchecked });
  };
  for (const call of pathsOf(extraction, HEADER)) judged(call, header(call.path));
  const lists = pathsOf(extraction, ["list"]);
  const rows = pathsOf(extraction, ROW);
  if (known) {
    for (const { line, path } of lists.filter((list) => !known.has(list.path))) {
      const message = `The table has no list "${path}": it has ${listed(known)}`;
      problems.push({ code: "UnknownList", line, message });
    }
  }
  if (lists.length === 0) {
    for (const { line, path } of rows) {
      const message = `"${path}" is a field of a row, and the code opens no list: read the rows from input.rows("…")`;
      problems.push({ code: "RowPathWithoutList", line, message });
    }
  } else {
    const opened = lists.map(({ path }) => path).filter((code) => known?.has(code) ?? true);
    // An unknown list is the problem then, not the fields of its rows.
    if (opened.length > 0) for (const call of rows) judged(call, row(opened, call.path));
  }
  for (const { line, call, argument } of extraction.dynamicPrintCalls) {
    const message = `WMS collects the print data before the run, so what the code reads is a text in quotes, and not ${call}(${argument})`;
    problems.push({ code: "DynamicPrintPath", line, message });
  }
  return { problems, unchecked };
}

export function printEventProblems({ eventUses }: Extraction): LineProblem[] {
  const message = "A print form has no event, as a print starts it: the print data is in input";
  return [...new Set(eventUses)].map((line) => ({ code: "EventInPrintForm", line, message }));
}

/** A calculation reaches no connection, so one it names is refused whatever its name. */
export function calculationConnectionProblems({ references, dynamicReferences }: Extraction): LineProblem[] {
  const lines = [...references, ...dynamicReferences]
    .filter(({ kind }) => kind === "connection")
    .map(({ line }) => line);
  const message = "The calculation of a layout calls no connection: it computes values from the print data alone";
  return [...new Set(lines)].map((line) => ({ code: "ConnectionInCalculation", line, message }));
}

/** What the calculation returns beside the names its layout declares, as far as the code tells. */
export function returnProblems({ returns }: Extraction, computed: ComputedNames): LineProblem[] {
  return returns.flatMap(({ entries }) =>
    entries.flatMap(({ line, key, value }) => {
      switch (key) {
        case "fields":
          return undeclared(objects(value), "the header", computed.header);
        case "pages":
          return undeclared(elements(value), "a page", computed.pages);
        case "rows":
          return objects(value).flatMap((rows) => listProblems(rows, computed.rows));
        default: {
          const message = `A calculation returns fields, pages and rows, and no "${key}"`;
          return [{ code: "ReturnUnknownSection", line, message }];
        }
      }
    }),
  );
}

function listProblems(rows: ObjectShape, declared: ComputedNames["rows"]): LineProblem[] {
  return rows.entries.flatMap(({ line, key, value }) => {
    const names = declared.get(key);
    if (names) return undeclared(elements(value), `a row of "${key}"`, names);
    const message = `The layout computes nothing for the rows of "${key}": "computed" of layout.json has ${listed(declared)}`;
    return [{ code: "ReturnUndeclaredList", line, message }];
  });
}

function undeclared(objects: ObjectShape[], of: string, declared: Set<string>): LineProblem[] {
  return objects
    .flatMap(({ entries }) => entries)
    .filter(({ key }) => !declared.has(key))
    .map(({ line, key }) => {
      const message = `The layout computes no "${key}" for ${of}: "computed" of layout.json has ${listed(declared)}`;
      return { code: "ReturnUndeclaredField", line, message };
    });
}

const objects = (shape: Shape): ObjectShape[] => (shape && "entries" in shape ? [shape] : []);
const elements = (shape: Shape): ObjectShape[] => (shape && "elements" in shape ? shape.elements.flatMap(objects) : []);

const listed = (names: { keys(): Iterable<string> }): string => [...names.keys()].sort().join(", ") || "none";
