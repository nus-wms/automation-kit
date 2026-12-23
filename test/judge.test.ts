import assert from "node:assert/strict";
import { test } from "node:test";
import { judge, type PathVerdict, type SourceProblem, type Surroundings } from "../src/check/source/judge.js";

const around: Surroundings = {
  connections: new Set(["chat"]),
  variables: new Set(["PRINTER"]),
  snippets: new Map(),
  path: () => ({ ok: true }),
};

const problems = (code: string, more: Partial<Surroundings> = {}): SourceProblem[] =>
  judge({ code, file: "index.js" }, { ...around, ...more }).problems;

const brief = (found: SourceProblem[]): [string, number | undefined][] => found.map(({ code, line }) => [code, line]);

test("a problem has the same line with every kind of line end", () => {
  for (const end of ["\n", "\r\n", "\r"]) {
    const unknown = ["export default function () {", "", "  wms.connections.fax.get('/');", "}"].join(end);
    assert.deepEqual(brief(problems(unknown)), [["UnknownConnection", 3]]);
    assert.deepEqual(brief(problems(["", "", "const = 1;"].join(end))), [["Syntax", 3]]);
  }
});

test("without the company's names only the way they are written is judged", () => {
  const { connections, variables, ...unnamed } = around;
  assert.ok(connections && variables);
  const code = "wms.connections.fax.get('/');\nwms.connections[name].get('/');\nwms.log(wms.variables.NONE);";
  assert.deepEqual(brief(judge({ code, file: "index.js" }, unnamed).problems), [["DynamicConnection", 2]]);
});

test("a path that cannot be judged is told once and is no problem", () => {
  const path = (asked: string): PathVerdict =>
    asked === "data.lotId.name" ? { unchecked: "no such object" } : { ok: true };
  const code = "event.get('data.code');\nevent.get('data.lotId.name');\nevent.get('data.lotId.name');";
  assert.deepEqual(judge({ code, file: "index.js" }, { ...around, path }), {
    problems: [],
    unchecked: [{ line: 2, path: "data.lotId.name", reason: "no such object" }],
  });
});

test("a path that leads to no field is a problem where it is read first", () => {
  const path = (): PathVerdict => ({ code: "UnknownField", message: "There is no such field" });
  const code = "\nevent.get('data.cod');\nevent.get('data.cod');";
  assert.deepEqual(problems(code, { path }), [{ code: "UnknownField", line: 2, message: "There is no such field" }]);
});

test("an unknown name tells what there is and to export again", () => {
  const [connection, variable, snippet] = problems(
    "wms.connections.fax.get('/');\nwms.log(wms.variables.NONE);\nwms.snippets.none({});",
  );
  assert.match(connection?.message ?? "", /"fax".*chat.*export the project again/s);
  assert.match(variable?.message ?? "", /"NONE".*PRINTER.*export the project again/s);
  assert.match(snippet?.message ?? "", /"none".*shared\/none/s);
});

test("the shared snippets of a large project are judged in a moment of work", () => {
  const extraction = (calls: string[]) => ({
    calls: [],
    dynamicCalls: [],
    dynamicReferences: [],
    snippetCalls: [],
    eventUses: [],
    indirectWms: [],
    imports: [],
    dynamicImports: [],
    inputUses: [],
    references: calls.map((name) => ({ line: 1, kind: "snippet" as const, name })),
  });
  const names = Array.from({ length: 30 }, (_, index) => `s${index}`);
  // Every snippet calls all that follow it: 2^29 different ways lead to the last one.
  const snippets = new Map(
    names.map((name, index) => [name, { params: [], extraction: extraction(names.slice(index + 1)) }]),
  );
  assert.deepEqual(brief(problems("wms.snippets.s0({});", { snippets })), [
    ["TooDeepChain", 1],
    ["TooManySnippets", undefined],
  ]);
});
