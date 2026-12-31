import type { Param } from "../../run/model.js";
import { compile } from "../../run/source.js";
import { chainProblems, connectionReaches } from "./chain.js";
import { type Extraction, extract, type Reference, type SnippetCall } from "./extract.js";
import {
  calculationConnectionProblems,
  type ComputedNames,
  countOfFields,
  printEventProblems,
  printPathProblems,
  type PrintScope,
  returnProblems,
} from "./print.js";
import { normalized } from "./scan.js";

/** The rules by which WMS refuses the code of a save, in its order; `code` is the name each has there. */
export interface SourceProblem {
  code: string;
  line?: number;
  message: string;
}

/** Whether a path leads to a field; `unchecked` is why that cannot be told. */
export type PathVerdict = { ok: true } | { unchecked: string } | { code: string; message: string };

/** What the code is judged against. */
export interface Surroundings {
  /** The names of the company; absent when nobody knows them, and then they are not judged. */
  connections?: Set<string>;
  variables?: Set<string>;
  snippets: Map<string, { params: Param[]; extraction: Extraction }>;
}

/** One file of code as what it is. */
export type Code = { code: string; file: string } & (
  | {
      kind: "subscription";
      /** Judges a path that starts in the event. */
      path(path: string): PathVerdict;
    }
  | { kind: "snippet"; snippet: string }
  | { kind: "form"; scope: PrintScope }
  /** The calculation of a layout; without `computed` what it returns is not judged. */
  | { kind: "calculation"; scope: PrintScope; computed?: ComputedNames }
);

export interface Judgement {
  problems: SourceProblem[];
  /** The paths nobody could judge, each at its first line. */
  unchecked: { line: number; path: string; reason: string }[];
}

const LIBRARIES = ["wms", "decimal.js"];
const MAX_PATHS = 100;
const BLANK = /^[\t-\r\u001c-\u001f\p{Z}]*$/u;
const EVENT_PATH = /^(?:context|data)(?:\.[^.]+)+$/;

/** Added to what is wrong only by the description of the company, which may be older than the company. */
export const EXPORT_AGAIN = "If it was added in WMS after the export, export the project again";

/** Judges the code step by step; a step that finds problems is the last one. */
export function judge(source: Code, around: Surroundings): Judgement {
  const { file, kind } = source;
  const code = normalized(source.code);
  if (BLANK.test(code)) return refused([{ code: "EmptyCode", message: "The file has no code" }]);
  const extraction = extract(code);
  const compiled = compile({ code, file }, kind === "snippet" ? "shared" : "entry");
  if ("problem" in compiled) return refused(syntaxProblems(compiled.problem, extraction));
  const { problems, unchecked } = nameProblems(extraction, source, around);
  if (problems.length > 0) return { problems, unchecked };
  const chain = chainProblems(extraction, kind === "snippet" ? source.snippet : undefined, around.snippets);
  if (kind === "calculation") chain.push(...connectionReaches(extraction, around.snippets));
  return { problems: chain, unchecked };
}

const refused = (problems: SourceProblem[]): Judgement => ({ problems, unchecked: [] });

type LineProblem = SourceProblem & { line: number };

/** The engine stops at an import it cannot read, so what is wrong with the imports says more. */
function syntaxProblems(syntax: { message: string; line?: number }, extraction: Extraction): SourceProblem[] {
  const imports = importProblems(extraction).sort(byLine);
  return imports.some(({ line }) => line === syntax.line) ? imports : [{ code: "Syntax", ...syntax }];
}

function nameProblems(extraction: Extraction, source: Code, around: Surroundings): Judgement {
  const { problems: paths, unchecked } = dataProblems(extraction, source);
  const isCalculation = source.kind === "calculation";
  const problems: SourceProblem[] = [
    ...paths,
    ...importProblems(extraction),
    ...parameterProblems(extraction),
    ...(isCalculation ? calculationConnectionProblems(extraction) : []),
    ...referenceProblems(isCalculation ? withoutConnections(extraction) : extraction, around),
    ...extraction.snippetCalls.flatMap((call) => callProblems(call, around)),
    ...(source.kind === "snippet" ? inputProblems(extraction, source.snippet, around) : []),
    ...(isCalculation && source.computed ? returnProblems(extraction, source.computed) : []),
  ].sort(byLine);
  const isPrint = isCalculation || source.kind === "form";
  // WMS counts those of the event in a shared snippet too, where a parameter of its own may be named event.
  const count = isPrint ? countOfFields(extraction) : pathsOf(extraction).length;
  if (count > MAX_PATHS) {
    const of = isPrint ? "the print data" : "the event";
    const message = `The code reads ${count} fields of ${of}, and WMS takes at most ${MAX_PATHS}`;
    problems.push({ code: "TooManyFields", message });
  }
  return { problems, unchecked };
}

const byLine = (a: LineProblem, b: LineProblem): number => a.line - b.line;

/** What is wrong with the data the code reads: that of an event, of a print, or an event where there is none. */
function dataProblems(
  extraction: Extraction,
  source: Code,
): { problems: LineProblem[]; unchecked: Judgement["unchecked"] } {
  if (source.kind === "subscription") return pathProblems(extraction, source.path);
  if (source.kind === "snippet") return { problems: eventProblems(extraction), unchecked: [] };
  const { problems, unchecked } = printPathProblems(extraction, source.scope);
  return { problems: [...problems, ...printEventProblems(extraction)], unchecked };
}

function withoutConnections(extraction: Extraction): Extraction {
  const others = <T extends { kind: string }>(found: T[]) => found.filter(({ kind }) => kind !== "connection");
  const { references, dynamicReferences } = extraction;
  return { ...extraction, references: others(references), dynamicReferences: others(dynamicReferences) };
}

const pathsOf = ({ calls }: Extraction) => distinct(calls, ({ path }) => path);

function pathProblems(extraction: Extraction, judgePath: (path: string) => PathVerdict) {
  const problems: LineProblem[] = [];
  const unchecked: Judgement["unchecked"] = [];
  for (const { line, path } of pathsOf(extraction)) {
    const verdict = EVENT_PATH.test(path) ? judgePath(path) : outsideEvent(path);
    if ("code" in verdict) problems.push({ line, ...verdict });
    if ("unchecked" in verdict) unchecked.push({ line, path, reason: verdict.unchecked });
  }
  for (const { line, argument } of extraction.dynamicCalls) {
    const message = `WMS collects the fields before the run, so a path is a text in quotes, such as "data.lotId.name", and not event.get(${argument})`;
    problems.push({ code: "DynamicPath", line, message });
  }
  return { problems, unchecked };
}

function outsideEvent(path: string): { code: string; message: string } {
  const message = `The path "${path}" leads to no field of the event: it starts with data. or context., as "data.barcode" does`;
  return { code: "PathOutsideEvent", message };
}

function eventProblems({ eventUses }: Extraction): LineProblem[] {
  const message =
    "A shared snippet has no event, as subscriptions of different events call it: let the caller pass the value as a parameter";
  return [...new Set(eventUses)].map((line) => ({ code: "EventInSnippet", line, message }));
}

function importProblems({ imports, dynamicImports }: Extraction): LineProblem[] {
  const problems = imports.flatMap(({ line, module, atStart }) => {
    const found: LineProblem[] = [];
    if (!atStart) found.push({ code: "ImportAfterCode", line, message: "Imports come first, before any other code" });
    if (module !== undefined && !LIBRARIES.includes(module)) {
      const message = `There is no library "${module}": WMS has ${LIBRARIES.join(", ")}`;
      found.push({ code: "UnknownLibrary", line, message });
    }
    return found;
  });
  const dynamic = dynamicImports.map(({ line, argument }) => ({
    code: "DynamicImport",
    line,
    message: `import(${argument}) is a call of the run: write an import declaration at the start of the code`,
  }));
  return [...problems, ...dynamic];
}

function parameterProblems({ parametersLine: line }: Extraction): LineProblem[] {
  const message = "The exported function is called without arguments: remove its parameters and read event or input";
  return line === undefined ? [] : [{ code: "ExportedFunctionParameters", line, message }];
}

const KINDS = {
  connection: { code: "Connection", example: 'wms.connections["print-server"]' },
  variable: { code: "Variable", example: "wms.variables.PRINTER" },
  snippet: { code: "Snippet", example: "wms.snippets.printLabel(…)" },
};

function referenceProblems(extraction: Extraction, around: Surroundings): LineProblem[] {
  const names = distinct(extraction.references, ({ kind, name }) => `${kind} ${name}`);
  const dynamic = extraction.dynamicReferences.map(({ line, kind }) => ({
    code: `Dynamic${KINDS[kind].code}`,
    line,
    message: `WMS collects the names before the run, so a ${kind} is named in the code: ${KINDS[kind].example}`,
  }));
  const indirect = distinct(extraction.indirectWms, ({ line }) => line).map(({ line, excerpt }) => ({
    code: "IndirectWms",
    line,
    message: `WMS collects what the code reaches before the run, so wms is not handed on whole: ${excerpt}`,
  }));
  return [...names.flatMap((reference) => unknownName(reference, around)), ...dynamic, ...indirect];
}

function unknownName({ kind, name, line }: Reference, around: Surroundings): LineProblem[] {
  const known = kind === "snippet" ? around.snippets : around[`${kind}s`];
  if (!known || known.has(name)) return [];
  const list = [...known.keys()].sort();
  const what = kind === "snippet" ? "The project has no shared snippet" : `The company has no ${kind}`;
  const there = `${what} "${name}": it has ${list.length === 0 ? "none" : list.join(", ")}`;
  const advice = kind === "snippet" ? `Its place is shared/${name}` : EXPORT_AGAIN;
  return [{ code: `Unknown${KINDS[kind].code}`, line, message: `${there}. ${advice}` }];
}

function callProblems({ line, snippet, keys }: SnippetCall, { snippets }: Surroundings): LineProblem[] {
  const params = snippets.get(snippet)?.params;
  if (!params || !keys) return [];
  const missing = params
    .filter(({ name, required }) => required && !keys.has(name))
    .map(({ name }) => {
      return { code: "MissingParameter", line, message: `The call of ${snippet} lacks its required parameter ${name}` };
    });
  const unknown = [...keys]
    .filter((key) => !params.some(({ name }) => name === key))
    .map((key) => ({ code: "UnknownParameter", line, message: noParameter(snippet, key, params) }));
  return [...missing, ...unknown];
}

function inputProblems({ inputUses }: Extraction, own: string, { snippets }: Surroundings): LineProblem[] {
  const params = snippets.get(own)?.params ?? [];
  return distinct(inputUses, ({ line, name }) => `${line} ${name}`)
    .filter((use) => !params.some(({ name }) => name === use.name))
    .map(({ line, name }) => ({ code: "UnknownInput", line, message: noParameter(own, name, params) }));
}

function noParameter(snippet: string, name: string, params: Param[]): string {
  const signature = params.map((param) => (param.required ? param.name : `${param.name} (optional)`));
  return `${snippet} has no parameter ${name}: it takes ${signature.length === 0 ? "none" : signature.join(", ")}`;
}

/** The first item of each key. */
function distinct<T>(items: T[], keyOf: (item: T) => unknown): T[] {
  const seen = new Set<unknown>();
  return items.filter((item) => {
    const key = keyOf(item);
    return !seen.has(key) && seen.add(key);
  });
}
