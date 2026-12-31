import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  execute,
  type Entry,
  type Failure,
  type FieldValues,
  type LogLine,
  type Param,
  type PrintData,
  type Reply,
} from "../src/run/execute.js";

const SCENARIOS = new URL("../../scenarios/", import.meta.url);

/** What a print form's code reads; all but `user` and `form` has a default. */
type Print = Partial<PrintData> & Pick<PrintData, "user" | "form">;

interface Scenario {
  about: string;
  entry:
    { event: object; paths?: string[] } | { snippet: string; input: object } | { print: Print } | { compute: Print };
  snippets?: Record<string, Param[]>;
  variables?: Record<string, string>;
  /** What WMS answers in the company's own language, and in the others by their codes. */
  fields?: Record<string, unknown>;
  fieldsIn?: Record<string, Record<string, unknown>>;
  connections?: Record<string, Reply[]>;
  expect: {
    error?: Omit<Failure, "message" | "file"> & { message: string | null };
    logs?: LogLine[];
    requests?: { connection: string; method: string; path: string; headers: Record<string, string>; body?: string }[];
    result?: unknown;
    language?: string;
  };
}

const PRINT = ["fields", "labels", "lists", "pages", "copies", "user", "form", "language"];

/** The objects whose keys are names of the scenario's own. */
const NAMED = ["connections", "snippets", "entry.print.lists", "entry.compute.lists"];

// The kit runs nothing it does not understand: a key it skipped would be an expectation nobody checks.
const KEYS: Record<string, string[]> = {
  "": ["about", "entry", "snippets", "variables", "fields", "fieldsIn", "connections", "expect"],
  entry: ["event", "paths", "snippet", "input", "print", "compute"],
  "entry.print": PRINT,
  "entry.print.lists.*[]": ["fields", "labels"],
  "entry.compute": PRINT,
  "entry.compute.lists.*[]": ["fields", "labels"],
  expect: ["error", "logs", "requests", "result", "language"],
  "expect.error": [
    "kind",
    "message",
    "line",
    "frames",
    "connection",
    "httpStatus",
    "limit",
    "refusal",
    "target",
  ].concat("parameter"),
  "expect.error.frames[]": ["snippet", "line"],
  "expect.error.parameter": ["code", "snippet", "parameter", "expected", "received", "preview"],
  "expect.logs[]": ["level", "text", "source"],
  "expect.requests[]": ["connection", "method", "path", "headers", "body"],
  "connections.*[]": ["status", "headers", "body", "unreachable"],
  "snippets.*[]": ["name", "type", "required"],
};

function refuseUnknown(node: unknown, at = ""): void {
  if (typeof node !== "object" || node === null) return;
  if (Array.isArray(node)) {
    for (const element of node) refuseUnknown(element, `${at}[]`);
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    const any = NAMED.includes(at);
    if (!any) assert.ok(KEYS[at]?.includes(key), `unknown key "${key}" in ${at || "the scenario"}`);
    const inside = any ? `${at}.*` : at === "" ? key : `${at}.${key}`;
    if (inside in KEYS || NAMED.includes(inside)) refuseUnknown(value, inside);
    else if (Object.keys(KEYS).some((known) => known.startsWith(`${inside}[`) || known.startsWith(`${inside}.`))) {
      refuseUnknown(value, inside);
    }
  }
}

function printData({ lists = {}, ...given }: Print): PrintData {
  const whole = Object.entries(lists).map(([code, rows]) => [
    code,
    rows.map((row) => ({ fields: {}, labels: {}, ...row })),
  ]);
  const usual = { fields: {}, labels: {}, pages: [{}], copies: 1, language: null };
  return { ...usual, ...given, lists: Object.fromEntries(whole) as PrintData["lists"] };
}

function started(entry: Scenario["entry"], code: () => string, fields: FieldValues): Entry {
  if ("snippet" in entry) return { kind: "snippet", ...entry };
  const source = { file: "index.js", code: code() };
  if ("event" in entry) return { kind: "subscription", source, event: entry.event, fields };
  if ("print" in entry) return { kind: "form", source, input: printData(entry.print), compute: false };
  return { kind: "form", source, input: printData(entry.compute), compute: true };
}

function runScenario(name: string): void {
  const folder = new URL(`${name}/`, SCENARIOS);
  const read = (file: string) => readFileSync(new URL(file, folder), "utf8");
  const scenario = JSON.parse(read("scenario.json")) as Scenario;
  refuseUnknown(scenario);
  const { entry, snippets = {}, variables = {}, fields = {}, fieldsIn = {}, connections = {}, expect } = scenario;
  const files = readdirSync(folder).filter((file) => file !== "scenario.json");
  const sources = [...("snippet" in entry ? [] : ["index"]), ...Object.keys(snippets)].map((code) => `${code}.js`);
  assert.deepEqual(files.sort(), sources.sort());

  const field = (path: string, language: string | undefined): unknown => {
    assert.ok("paths" in entry && entry.paths?.includes(path), `the code reads ${path}, which "paths" does not name`);
    return (language === undefined ? fields : (fieldsIn[language] ?? {}))[path];
  };
  const outcome = execute({
    entry: started(entry, () => read("index.js"), field),
    snippets: Object.entries(snippets).map(([snippet, params]) => {
      return { snippet, params, file: `${snippet}.js`, code: read(`${snippet}.js`) };
    }),
    variables,
    connections,
    limitMs: 1000,
  });

  const { error, requests, ...rest } = outcome;
  const { error: expected, ...others } = expect;
  // The words of an engine are its own.
  const words = expected?.message === null && error !== undefined && error.message !== "" ? null : error?.message;
  const { file: _, ...failure } = error ?? { file: undefined };
  assert.deepEqual(
    { ...rest, error: error && { ...failure, message: words }, requests: requests.map(({ json: _, ...sent }) => sent) },
    { logs: [], requests: [], ...others, error: expected },
  );
}

const names = readdirSync(SCENARIOS, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map(({ name }) => name);

test("there are scenarios", () => assert.ok(names.length > 0));

test("an unknown key fails a scenario at any level", () => {
  assert.doesNotThrow(() => refuseUnknown({ about: "", expect: { error: { frames: [{ line: 1 }] } } }));
  const wrong: object[] = [
    { abot: "" },
    { expect: { log: [] } },
    { expect: { error: { lines: 1 } } },
    { expect: { error: { frames: [{ column: 1 }] } } },
    { expect: { error: { parameter: { name: "a" } } } },
    { expect: { requests: [{ json: {} }] } },
    { connections: { printer: [{ json: {} }] } },
    { snippets: { printLabel: [{ description: "" }] } },
    { entry: { print: { field: {} } } },
    { entry: { compute: { lists: { loans: [{ values: {} }] } } } },
  ];
  for (const scenario of wrong) assert.throws(() => refuseUnknown(scenario), /unknown key/, JSON.stringify(scenario));
});

for (const name of names) test(`scenario ${name}`, () => runScenario(name));
