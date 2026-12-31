import assert from "node:assert/strict";
import { test } from "node:test";
import { extract } from "../src/check/source/extract.js";

const lines = (found: { line: number }[]): number[] => found.map(({ line }) => line);
const each = (codes: string[], judge: (code: string) => void): void => codes.forEach(judge);

test("finds quoted paths in order with their lines", () => {
  const code = `const a = event.get("data.barcode");\nconst b = event.get('data.lotId.name');\nconst c = event.get(\`data.productId.article\`);`;
  assert.deepEqual(extract(code).calls, [
    { line: 1, path: "data.barcode" },
    { line: 2, path: "data.lotId.name" },
    { line: 3, path: "data.productId.article" },
  ]);
});

test("a call inside a comment, a string or template text is not collected", () => {
  const code =
    `// event.get("data.a")\n/* event.get("data.b") */\nconst s = 'event.get("data.c")';\n` +
    'const t = `event.get("data.d") ${ "event.get(\\"data.e\\")" }`;';
  assert.deepEqual(extract(code).calls, []);
});

test("a call inside a template interpolation is code, also when templates nest", () => {
  const code =
    "const l = `Label ${event.get(\"data.barcode\")}`;\nconst m = `a ${`b ${event.get('data.lotId.name')}`}`;";
  assert.deepEqual(extract(code).calls, [
    { line: 1, path: "data.barcode" },
    { line: 2, path: "data.lotId.name" },
  ]);
});

test("a variable, concatenated, second or missing argument is dynamic", () => {
  const code =
    'event.get(p);\nevent.get("data." + k);\nevent.get(`data.${k}`);\nevent.get("data.a", 1);\nconst g = event.get;';
  const { dynamicCalls } = extract(code);
  assert.deepEqual(lines(dynamicCalls), [1, 2, 3, 4, 5]);
  assert.deepEqual(dynamicCalls[0], { line: 1, argument: "p" });
});

test("each kind of line end counts as one line break", () => {
  for (const end of ["\n", "\r\n", "\r"]) {
    assert.deepEqual(lines(extract(`a;${end}b;${end}event.get("data.barcode")`).calls), [3]);
  }
});

test("whitespace between tokens is allowed and similar identifiers are ignored", () => {
  const code = 'event . get ( "data.barcode" );\nmyevent.get("data.x");\nevent2.get("data.y");';
  assert.deepEqual(extract(code).calls, [{ line: 1, path: "data.barcode" }]);
});

test("bracket and dot forms are references", () => {
  const code = 'wms.connections["print-server"].post("/labels", {})\nconst k = wms.variables.API_KEY';
  assert.deepEqual(extract(code).references, [
    { line: 1, kind: "connection", name: "print-server" },
    { line: 2, kind: "variable", name: "API_KEY" },
  ]);
});

test("a computed key and the bare object are dynamic", () => {
  const code = 'wms.connections[name].post("/x")\nconst c = wms.connections\nconst v = wms.variables[`K${n}`]';
  const { references, dynamicReferences } = extract(code);
  assert.deepEqual(references, []);
  assert.deepEqual(dynamicReferences, [
    { line: 1, kind: "connection" },
    { line: 2, kind: "connection" },
    { line: 3, kind: "variable" },
  ]);
});

test("comments and strings hide references, a template interpolation shows them", () => {
  const code = '// wms.connections["a"]\nconst s = \'wms.variables.B\';\nconst t = `${wms.variables["API_KEY"]}`;';
  assert.deepEqual(extract(code).references, [{ line: 3, kind: "variable", name: "API_KEY" }]);
});

test("wms.log and a member named wms are not references", () => {
  const { references, dynamicReferences } = extract('wms.log("x");\nx.wms.connections["a"].post("/")');
  assert.deepEqual([references, dynamicReferences], [[], []]);
});

test("a shared snippet is a reference in either form, and a computed name is dynamic", () => {
  assert.deepEqual(extract('wms.snippets.printLabel({});\nwms.snippets["printLabel"]({})').references, [
    { line: 1, kind: "snippet", name: "printLabel" },
    { line: 2, kind: "snippet", name: "printLabel" },
  ]);
  assert.deepEqual(extract("\nwms.snippets[name]({})").dynamicReferences, [{ line: 2, kind: "snippet" }]);
});

test("literal keys are read: shorthand, quoted, nested values ignored", () => {
  const code = 'wms.snippets.printLabel({ printer, "code": x, data: { a: 1, b: f(2, 3) } })';
  const keys = new Set(["printer", "code", "data"]);
  assert.deepEqual(extract(code).snippetCalls, [{ line: 1, snippet: "printLabel", keys }]);
});

test("a spread, a computed key or a variable argument gives no keys", () => {
  const code =
    "wms.snippets.a({ ...base });\nwms.snippets.b({ [k]: 1 });\nwms.snippets.c(data);\nwms.snippets.d({ x: 1 }, 2)";
  assert.deepEqual(extract(code).snippetCalls, [
    { line: 1, snippet: "a" },
    { line: 2, snippet: "b" },
    { line: 3, snippet: "c" },
    { line: 4, snippet: "d" },
  ]);
});

test("no argument gives an empty key set", () => {
  assert.deepEqual(extract("wms.snippets.printLabel()").snippetCalls, [
    { line: 1, snippet: "printLabel", keys: new Set() },
  ]);
});

test("event as a free name is a use, input.event and an event: key are not", () => {
  const code = 'const e = event;\ninput.event;\nconst o = { event: 1 };\nevent.get("data.x")';
  assert.deepEqual(extract(code).eventUses, [1, 4]);
});

test("a source that binds its own event does not use the subscription's", () => {
  each(
    [
      "input.items.forEach(event => wms.log(event.id));",
      "input.items.forEach((item, event) => wms.log(event));",
      "const event = input.event;\nreturn event.id;",
      "function label(event) { return event.code; }\nreturn label(input);",
      "try { wms.log(1); } catch (event) { wms.log(event.message); }",
    ],
    (code) => assert.deepEqual(extract(code).eventUses, [], code),
  );
});

test("every form that hands wms on is indirect", () => {
  const code =
    'const w = wms;\nwms["connections"]["a"];\nwith (wms) { connections["a"] }\ntypeof wms;\nf(wms);\n' +
    "const o = { wms };\nwms?.log(1);\nconst t = `${wms}`;";
  assert.deepEqual(lines(extract(code).indirectWms), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(extract('  const w = wms;\nw.connections["a"].post("/")').indirectWms, [
    { line: 1, excerpt: "const w = wms;" },
  ]);
});

test("a destructuring with a default value over several lines names the line of wms", () => {
  assert.deepEqual(extract("const {\r\n  connections = {}\r\n} = wms;").indirectWms, [
    { line: 3, excerpt: "} = wms;" },
  ]);
});

test("globalThis.wms and this.wms are wms itself", () => {
  const code = 'globalThis.wms.connections["a"].post("/");\nthis.wms.variables.B;\nconst w = globalThis.wms;';
  const { references, indirectWms } = extract(code);
  assert.deepEqual(references, [
    { line: 1, kind: "connection", name: "a" },
    { line: 2, kind: "variable", name: "B" },
  ]);
  assert.deepEqual(lines(indirectWms), [3]);
});

test("direct forms, a member named wms, an object key, text and comments are not indirect", () => {
  const code =
    'wms.log("x");\nwms.connections["a"];\nx.wms;\nconst o = { wms: 1 };\n// = wms\nconst s = \'wms\';\nconst t = `wms`;';
  assert.deepEqual(extract(code).indirectWms, []);
});

test("a spread of wms or of its members is not member access", () => {
  const { indirectWms, dynamicReferences } = extract(
    "const w = { ...wms };\nconst c = { ...wms.connections };\nconst g = { ...globalThis.wms };",
  );
  assert.deepEqual(lines(indirectWms), [1, 3]);
  assert.deepEqual(dynamicReferences, [{ line: 2, kind: "connection" }]);
});

test("member and string-key reads of input are uses with their lines", () => {
  const code =
    "const a = input.copies;\nconst b = input?.copies;\nconst c = input['copies'];\n" +
    'const d = input["copies"];\nconst e = input[`copies`];\nconst f = input?.["copies"];';
  assert.deepEqual(
    extract(code).inputUses,
    [1, 2, 3, 4, 5, 6].map((line) => ({ line, name: "copies" })),
  );
});

test("what reads no parameter of input by a literal name is no use", () => {
  each(
    [
      "input[`c${x}`]",
      "input[x]",
      'input[a + "b"]',
      "obj.input.copies",
      "const o = { input: 1 };",
      "const { copies } = input;",
      "send(input);",
      "const n = input ? .5 : 1;",
      '// input.copies\nconst s = "input.copies";',
      ...["hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "toString", "toLocaleString", "valueOf"].map(
        (member) => `input.${member}("title")`,
      ),
      "input.constructor",
    ],
    (code) => assert.deepEqual(extract(code).inputUses, [], code),
  );
});

test("a source that declares its own input reports no use", () => {
  each(
    [
      "const input = {};\ninput.copies;",
      "let input;\ninput.copies;",
      "var input;\ninput.copies;",
      "function f(input) {}\ninput.copies;",
      "const g = (input) => input.x;",
      "const h = input => input.x;",
      "try {} catch (input) {}\ninput.copies;",
    ],
    (code) => assert.deepEqual(extract(code).inputUses, [], code),
  );
});

test("an excerpt shows the use and at most 60 characters around it", () => {
  const excerpt = (code: string): string | undefined => extract(code).indirectWms[0]?.excerpt;
  const line = 'const options = { api: wms, label: "The label of a lot", copies: 2, printer: "zebra" };';
  assert.equal(excerpt(line), line.slice(0, 60));
  const middle = `${"const a = 1;".repeat(10)} f(wms);${" const b = 2;".repeat(10)}`;
  assert.equal(excerpt(middle), "1;const a = 1;const a = 1; f(wms); const b = 2; const b = 2");
  assert.equal(excerpt(`${" ".repeat(80)}const w = wms;`), "const w = wms;");
});

test("imports at the start carry their module and line", () => {
  const code =
    '// libraries\nimport Decimal from "decimal.js";\n\nimport {\n  connections as con,\n  log,\n} from "wms"\n' +
    "import * as all from 'wms'; import \"decimal.js\";\nconst a = 1;";
  assert.deepEqual(extract(code).imports, [
    { line: 2, module: "decimal.js", atStart: true },
    { line: 4, module: "wms", atStart: true },
    { line: 8, module: "wms", atStart: true },
    { line: 8, module: "decimal.js", atStart: true },
  ]);
  assert.deepEqual(extract('\uFEFFimport Decimal from "decimal.js";').imports, [
    { line: 1, module: "decimal.js", atStart: true },
  ]);
});

test("an import after any other code is not at the start", () => {
  each(
    [
      'const a = 1;\nimport Decimal from "decimal.js";',
      '"use strict";\nimport Decimal from "decimal.js";',
      'import D from "wms"\n;\nimport Decimal from "decimal.js";',
      'import D from "wms" /* end */;\nimport Decimal from "decimal.js";',
    ],
    (code) => {
      const line = code.split("\n").length;
      assert.deepEqual(extract(code).imports.at(-1), { line, module: "decimal.js", atStart: false }, code);
    },
  );
});

test("an import naming no module ends at its semicolon, and the code after it is read", () => {
  const { imports, references } = extract('import Decimal;\nwms.connections["a"];');
  assert.deepEqual(imports, [{ line: 1, atStart: true }]);
  assert.deepEqual(references, [{ line: 2, kind: "connection", name: "a" }]);
});

test("import() is a dynamic import with its argument; import.meta, a member and a key are not imports", () => {
  const code =
    'const m = await import("decimal.js");\nimport.meta.url;\nx.import(1);\nconst o = { import: 1 };\nimport (name);';
  const { imports, dynamicImports } = extract(code);
  assert.deepEqual(dynamicImports, [
    { line: 1, argument: '"decimal.js"' },
    { line: 5, argument: "name" },
  ]);
  assert.deepEqual(imports, []);
});

test("an import in a comment, a string or a template is not an import", () => {
  const { imports, dynamicImports } = extract(
    '// import x from "lodash"\nconst s = \'import("lodash")\';\nconst t = `import y from "z"`;',
  );
  assert.deepEqual([imports, dynamicImports], [[], []]);
});

test("names imported from wms reach its connections, variables and shared snippets", () => {
  const code =
    'import { connections as con, variables as vars, snippets, log } from "wms";\n' +
    'con["print-server"].post("/api/print", {});\nconst k = vars.API_KEY;\n' +
    'snippets.printLabel({ printer: "zebra" });\nlog("sent");';
  const { references, snippetCalls, indirectWms } = extract(code);
  assert.deepEqual(references, [
    { line: 2, kind: "connection", name: "print-server" },
    { line: 3, kind: "variable", name: "API_KEY" },
    { line: 4, kind: "snippet", name: "printLabel" },
  ]);
  assert.deepEqual(snippetCalls, [{ line: 4, snippet: "printLabel", keys: new Set(["printer"]) }]);
  assert.deepEqual(indirectWms, []);
});

test("a computed name or the whole object through an alias is dynamic", () => {
  const code =
    'import { connections as con, variables } from "wms";\ncon[name].post("/");\nconst all = con;\nf(variables);';
  assert.deepEqual(extract(code).dynamicReferences, [
    { line: 2, kind: "connection" },
    { line: 3, kind: "connection" },
    { line: 4, kind: "variable" },
  ]);
});

test("the default and the namespace import are wms itself, and the namespace's default is too", () => {
  const code =
    'import api, * as ns from "wms";\napi.connections["a"];\nns.variables.B;\nns.default.snippets.c({});\nconst w = api;';
  const { references, indirectWms } = extract(code);
  assert.deepEqual(references, [
    { line: 2, kind: "connection", name: "a" },
    { line: 3, kind: "variable", name: "B" },
    { line: 4, kind: "snippet", name: "c" },
  ]);
  assert.deepEqual(lines(indirectWms), [5]);
});

test("a library's names and a member wms does not have hold nothing to collect", () => {
  const { references, dynamicReferences, indirectWms } = extract(
    'import Decimal from "decimal.js";\nimport { nope } from "wms";\nDecimal.set({});\nnope.x;',
  );
  assert.deepEqual([references, dynamicReferences, indirectWms], [[], [], []]);
});

test("destructuring wms, globalThis.wms or a name for it binds the same parts as an import", () => {
  const code =
    'const { connections: con, variables } = wms;\nlet { snippets } = globalThis.wms;\ncon["a"];\nvariables.B;\n' +
    'snippets.c({ x: 1 });\nimport api from "wms";\nconst { connections } = api\nconnections.d;';
  const { references, snippetCalls, indirectWms } = extract(code);
  assert.deepEqual(references, [
    { line: 3, kind: "connection", name: "a" },
    { line: 4, kind: "variable", name: "B" },
    { line: 5, kind: "snippet", name: "c" },
    { line: 8, kind: "connection", name: "d" },
  ]);
  assert.deepEqual(snippetCalls, [{ line: 5, snippet: "c", keys: new Set(["x"]) }]);
  assert.deepEqual(indirectWms, []);
});

test("a destructured name is followed above its declaration and over several lines", () => {
  const code = 'function send() { con["a"].post("/"); }\r\nconst {\r\n  connections: con\r\n} = wms\r\nsend();';
  assert.deepEqual(extract(code).references, [{ line: 1, kind: "connection", name: "a" }]);
  assert.deepEqual(extract(code).indirectWms, []);
});

test("a destructuring of wms that cannot be followed is indirect at wms", () => {
  const code =
    "const { connections = {} } = wms;\nconst { connections: { a } } = wms;\nconst { ...rest } = wms;\n" +
    "const { [k]: v } = wms;\nconst { connections } = wms || {};";
  assert.deepEqual(lines(extract(code).indirectWms), [1, 2, 3, 4, 5]);
});

test("wms as a key of a destructuring pattern is indirect, as a key of an object literal it is not", () => {
  const code =
    'const { wms: api } = globalThis;\nconst { "wms": w } = this;\n({ wms: x } = globalThis);\n' +
    "function f({ wms: y }) {}\nconst g = ({ wms: z }) => z;\nconst [{ wms: n }] = [globalThis];\n" +
    "const o = { wms: 1 };\nf({ wms: 2 });";
  assert.deepEqual(lines(extract(code).indirectWms), [1, 2, 3, 4, 5, 6]);
});

test("a binding named wms is refused unless it is the wms object itself", () => {
  const { references, indirectWms } = extract('import wms from "wms";\nwms.connections["a"];');
  assert.deepEqual(indirectWms, []);
  assert.deepEqual(references, [{ line: 2, kind: "connection", name: "a" }]);
  each(
    [
      'import { connections as wms } from "wms";',
      'import * as wms from "wms";',
      'import wms from "decimal.js";',
      "const { connections: wms } = wms;",
    ],
    (code) => assert.deepEqual(extract(code).indirectWms, [{ line: 1, excerpt: code }]),
  );
});

test("a name bound to two parts of wms is refused where it is bound the second time", () => {
  const code = "function a() { const { connections: x } = wms; }\nfunction b() { const { variables: x } = wms; }";
  assert.deepEqual(lines(extract(code).indirectWms), [2]);
});

test("a name every object has is no alias of wms", () => {
  const { references, dynamicReferences } = extract('constructor["a"];\ntoString.b;\nwms.constructor.x;');
  assert.deepEqual([references, dynamicReferences], [[], []]);
});

test("code reads the same whether it returns outside a function or exports the function", () => {
  const body =
    'const barcode = event.get("data.barcode");\nwms.connections["erp"].post("/x", { n: input.number });\n' +
    "wms.log(wms.variables.RATE, api.snippets.label({ code: barcode }), event.get(path));\nreturn { a: 1 };";
  const header = 'import api from "wms";\n';
  assert.deepEqual(extract(`${header}export default function () {\n${body}\n}`), extract(`${header}\n${body}`));
});

test("parameters of the exported function are found with their line", () => {
  each(
    [
      "export default function (event) {}",
      "export default function main({ a }) {}",
      "export default async function (a) {}",
      "export default (input) => 1;",
      "export default input => 1;",
      "export default async (a) => 1;",
      "export default async a => 1;",
      "export default (a, b) => ({});",
    ],
    (code) => assert.equal(extract(`const a = {};\n${code}`).parametersLine, 2, code),
  );
  assert.equal(extract("const r = s.replace(/\\(/g, '');\nexport default function (x) {}").parametersLine, 2);
});

test("a function without parameters, a name and code in the old form have none to refuse", () => {
  each(
    [
      "export default function () {}",
      "export default function main( /* none */ ) {}",
      "export default async () => 1;",
      "export default async function () {}",
      "function main(a) {}\nexport default main;",
      "export default (a);",
      "export default",
      "function helper(event) {}\nreturn helper(1);",
      'const s = "export default function (a) {}";',
      "// export default function (a) {}",
      "const r = /export default function (a)/;",
      "o.export\ndefault: (a) => 1;",
    ],
    (code) => assert.equal(extract(code).parametersLine, undefined, code),
  );
});

test("code that is cut off or has brackets of its own is read to its end", () => {
  each(["event.get(", "`${", "`a", '"a', "/* a", "wms.snippets.a({", "const { wms", "import {", ")]}", "\\"], (code) =>
    assert.doesNotThrow(() => extract(code), code),
  );
});

test("the paths of a print form are read by what they ask for", () => {
  const code = `input.get("title");
input.label("state");
for (const row of input.rows("loans")) row.field("readerId.name") + row.label("state");
input.rows("loans")[0].field(\`days\`);
order.input.get("a");
input.pages.map((page) => page.code);`;
  assert.deepEqual(extract(code).printCalls, [
    { line: 1, kind: "header", path: "title" },
    { line: 2, kind: "headerLabel", path: "state" },
    { line: 3, kind: "list", path: "loans" },
    { line: 3, kind: "row", path: "readerId.name" },
    { line: 3, kind: "rowLabel", path: "state" },
    { line: 4, kind: "list", path: "loans" },
    { line: 4, kind: "row", path: "days" },
  ]);
});

test("a path of a print form that is no plain text is dynamic, and names the call", () => {
  const { printCalls, dynamicPrintCalls } = extract(
    'input.get(path);\ninput.label("a" + b);\ninput.rows();\nrow.field(`a.${b}`);\nrow.label(k);\nconst g = input.get;',
  );
  assert.deepEqual(printCalls, []);
  assert.deepEqual(
    dynamicPrintCalls.map(({ line, call, argument }) => `${line} ${call}(${argument})`),
    ["1 input.get(path)", '2 input.label("a" + b)', "3 input.rows()", "4 field(`a.${b}`)", "5 label(k)"],
  );
});

test("a form with an input of its own reads no print data", () => {
  const { printCalls, dynamicPrintCalls } = extract('const input = load();\ninput.get("title");\nrow.field(k);');
  assert.deepEqual([printCalls, dynamicPrintCalls], [[], []]);
});
