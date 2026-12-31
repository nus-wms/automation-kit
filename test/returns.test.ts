import assert from "node:assert/strict";
import { test } from "node:test";
import { extract } from "../src/check/source/extract.js";
import type { ObjectShape, Shape } from "../src/check/source/returns.js";

/** An object as its keys with what each holds; `null` where the reader tells nothing. */
const plain = (shape: Shape): unknown => {
  if (shape === undefined) return null;
  if ("elements" in shape) return shape.elements.map(plain);
  return Object.fromEntries(shape.entries.map(({ key, value }) => [key, plain(value)]));
};
const returned = (code: string): unknown[] => extract(code).returns.map(plain);
const lines = (code: string): [number, string][] =>
  extract(code).returns.flatMap(({ entries }: ObjectShape) =>
    entries.map(({ line, key }): [number, string] => [line, key]),
  );

test("the fields and the rows mapped to objects are read with their lines", () => {
  const code = `const rows = input.rows("loans");
return {
  fields: { days: rows.length },
  rows: { loans: rows.map((row) => ({ weeks: Math.ceil(row.field("days") / 7) })) },
};`;
  assert.deepEqual(returned(code), [{ fields: { days: null }, rows: { loans: [{ weeks: null }] } }]);
  assert.deepEqual(lines(code), [
    [3, "fields"],
    [4, "rows"],
  ]);
});

test("a return of a function inside the code is not its own, one in a block is", () => {
  const code = `function build() { return { wrong: 1 }; }
const f = (x) => { return { wrong: 2 }; };
const o = { make() { return { wrong: 3 }; } };
input.rows("loans").map((row) => { return { wrong: 4 }; });
if (input.get("title")) { return { fields: {} }; }
try { x(); } catch (e) { return { pages: [] }; }
for await (const p of input.pages) { return { rows: {} }; }
class A { catch(e) { return { wrong: 5 }; } }
try { x(); } catch { return { last: 1 }; }`;
  assert.deepEqual(lines(code), [
    [5, "fields"],
    [6, "pages"],
    [7, "rows"],
    [9, "last"],
  ]);
});

test("the returns of an exported function are read, and no others", () => {
  const code = `const helper = () => { return { wrong: 1 }; };
export default function () {
  if (input.get("title")) { return { fields: {} }; }
  input.rows("loans").map((row) => { return { wrong: 2 }; });
  return { rows: {} };
}
function last() { return { wrong: 3 }; }`;
  assert.deepEqual(lines(code), [
    [3, "fields"],
    [5, "rows"],
  ]);
  for (const whole of [
    "export default () => { return { pages: [] }; };",
    "export default () => ({ pages: [] });",
    "export default async () => ({ pages: [] })",
    "export default async function main() { return { pages: [] }; }",
  ]) {
    assert.deepEqual(returned(whole), [{ pages: [] }], whole);
  }
});

test("what cannot be read for certain is left out", () => {
  assert.deepEqual(
    returned("return { ...base, [k]: 1, fields: { a: 1, ...more }, pages: [{ p: 1 }, extra], m() {}, rows };"),
    [{ fields: { a: null }, pages: [{ p: null }, null], rows: null }],
  );
  assert.deepEqual(returned(`return { "fields": { 'net weight': 1 } };`), [{ fields: { "net weight": null } }]);
  for (const code of [
    "return\n{ fields: {} };",
    "return { fields: {} }.fields;",
    "return { fields: { a: 1 };",
    "const r = /}/;\nreturn { fields: {} };",
    'const t = input.get("title").replace(/\\s+/g, " ");\nreturn { fields: { t } };',
    "const o = { return: { fields: {} } };\no.return({ a: 1 });",
    "function main() { return { a: 1 }; }\nexport default main;",
    "export default () => ({ a: 1 }).b;",
    "export default () => ({ a: 1 }, other);",
    "export default () => [{ a: 1 }];",
  ]) {
    assert.deepEqual(returned(code), [], code);
  }
  assert.deepEqual(returned('const half = input.get("days") / 2;\nreturn { fields: { half } };'), [
    { fields: { half: null } },
  ]);
});
