import assert from "node:assert/strict";
import { test } from "node:test";
import { call, param, run, shared, texts } from "./support.js";

test("each way to export a function runs it", () => {
  for (const code of [
    `export default function () { wms.log("ran"); }`,
    `export default async function () { await null; wms.log("ran"); }`,
    `export default function main() { wms.log("ran"); }`,
    `export default async function main() { wms.log("ran"); }`,
    `export default () => { wms.log("ran"); };`,
    `export default async () => { wms.log("ran"); }`,
    `const main = () => wms.log("ran");\nexport default main;`,
    `export default main;\nfunction main() { wms.log("ran"); }`,
    `export  default\nfunction () { wms.log("ran"); }`,
    `export default/* it */function/* runs */() { wms.log("ran"); }`,
    `import D from "decimal.js"; export default function () { wms.log("ran"); }`,
    `export default function () { wms.log("ran"); } // done`,
    `export default function () { wms.log("ran"); }\n(function () {})();`,
    `const say = () => wms.log(word);\nexport default function () { say(); }\nconst word = "ran";`,
    `const r = /[/"'\`(]/;\nexport default function () { wms.log("ran"); }`,
  ]) {
    const outcome = run(code);
    assert.deepEqual([texts(outcome), outcome.error], [["ran"], undefined], code);
  }
});

test("a shared snippet gives what the function returns, anew on every call", () => {
  const code = `let calls = 0;\nconst twice = (n) => n * 2;\nexport default function () { calls++; return [twice(input.n), calls]; }`;
  const calc = shared("calc", code, param("n", "NUMBER"));
  const outcome = run(`wms.log(wms.snippets.calc({ n: 2 }), wms.snippets.calc({ n: 3 }))`, { snippets: [calc] });
  assert.deepEqual(texts(outcome), ["[4,1] [6,1]"]);
  assert.deepEqual(call("calc", { n: 4 }, { snippets: [calc] }).result, [8, 1]);
});

test("a shared snippet in the new form may import", () => {
  const code = `import D from "decimal.js";\nexport default () => new D(input.a).plus(1).toString();`;
  assert.equal(call("calc", { a: "1.5" }, { snippets: [shared("calc", code, param("a"))] }).result, "2.5");
});

test("the function gets no arguments, and the code is strict", () => {
  assert.deepEqual(texts(run(`export default function () { wms.log(arguments.length, this === undefined); }`)), [
    "0 true",
  ]);
  const same = shared("same", `export default function () { return [arguments.length, this === undefined]; }`);
  assert.deepEqual(call("same", {}, { snippets: [same] }).result, [0, true]);
  assert.match(run(`export default function () { undeclared = 1; }`).error?.message ?? "", /^ReferenceError: /);
});

test("what a module does not allow is a syntax error at its line", () => {
  for (const line of ["return;", "await null;", "export default 1;", "export const a = 1;"]) {
    const { error, logs } = run(`export default function () { wms.log("ran"); }\n${line}`);
    assert.deepEqual([error?.kind, error?.line, logs], ["SYNTAX_ERROR", 2, []], line);
  }
  for (const code of [
    `export default function* () {}`,
    `export\ndefault () => 1;`,
    `export /* it */ default () => 1;`,
  ]) {
    assert.equal(run(code).error?.kind, "SYNTAX_ERROR", code);
  }
});

test("an export that is no function is named", () => {
  assert.equal(
    run(`export default { a: 1 };`).error?.message,
    "TypeError: What the code exports by default is not a function",
  );
  const bad = shared("bad", `export default 1;`);
  const { error } = run(`\nwms.snippets.bad()`, { snippets: [bad] });
  assert.equal(error?.message, "TypeError: Shared snippet bad: what it exports by default is not a function");
  assert.equal(error?.line, 2);
});

test("places are the author's and never the wrapper's", () => {
  const deep = shared("deep", `const a = 1;\r\nexport default function () {\r\n  null.x;\r\n}`);
  const { error } = run(`export default function () {\n  wms.snippets.deep();\n}`, { snippets: [deep] });
  assert.deepEqual(error?.frames, [{ snippet: "deep", line: 3 }, { line: 2 }]);
  const top = shared("top", `\nnull.x;\nexport default function () {}`);
  assert.deepEqual(run(`wms.snippets.top()`, { snippets: [top] }).error?.frames, [
    { snippet: "top", line: 2 },
    { line: 1 },
  ]);
});

test("words that are no export leave the code in the old form", () => {
  for (const code of [
    `wms.log("export default"); return;`,
    "wms.log(`\nexport default function () {}\n`.length > 0); return;",
    `// export default function () {}\nwms.log(1); return;`,
    `const o = { export: 1 };\nswitch (2) { case 1: o.export\ndefault: wms.log(1); }\nreturn;`,
    `const r = /export default/;\nwms.log(1); return;`,
    `const s = "a\\\r\nexport default 1;";\nwms.log(s.length); return;`,
  ]) {
    const outcome = run(code);
    assert.deepEqual([outcome.logs.length, outcome.error], [1, undefined], code);
  }
});
