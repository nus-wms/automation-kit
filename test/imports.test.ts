import assert from "node:assert/strict";
import { test } from "node:test";
import { KitError } from "../src/errors.js";
import { readHeader } from "../src/run/imports.js";
import { call, param, run, shared, texts } from "./support.js";

const syntax = (code: string) => {
  const { error, logs } = run(code);
  assert.equal(error?.kind, "SYNTAX_ERROR", `${code}: ${error?.message}`);
  assert.deepEqual(logs, []);
  assert.deepEqual(error?.frames, [{ line: error?.line }]);
  return { line: error?.line, message: error?.message ?? "" };
};

test("every form of an import binds what it names", () => {
  const code = `import Decimal from "decimal.js";
import { Decimal as Dec, default as again } from 'decimal.js';
import * as everything from "decimal.js";
import D, { Decimal as Third } from "decimal.js";
import F, * as rest from "decimal.js"
import "decimal.js";
wms.log([Dec, again, everything.Decimal, everything.default, D, Third, F, rest.default].every((x) => x === Decimal));
wms.log(new Decimal("0.1").plus("0.2").toString(), Object.keys(everything).join());`;
  assert.deepEqual(texts(run(code)), ["true", "0.3 Decimal,default"]);
});

test("the wms module gives the run's own objects", () => {
  const code = `import api, { connections as con, variables, snippets, log } from "wms";
log(api === wms, con === wms.connections, variables === wms.variables, snippets === wms.snippets, log === wms.log);
con["nope"];`;
  const outcome = run(code);
  assert.deepEqual(texts(outcome), ["true true true true true"]);
  assert.equal(outcome.error?.message, 'Error: Unknown connection "nope"');
  assert.equal(outcome.error?.line, 3);
});

test("an error after the imports is at the author's line", () => {
  assert.equal(run(`import Decimal from "decimal.js";\n\nnull.x;`).error?.line, 3);
  assert.equal(run(`import Decimal from "decimal.js"; null.x;`).error?.line, 1);
  assert.equal(syntax(`import Decimal from "decimal.js";\nconst a = ;`).line, 2);
  const spread = `// libraries\nimport {\n  Decimal,\n} from "decimal.js";\n\n/* again */\nimport D from 'decimal.js';\nwms.log(Decimal === D);\nnull.x;`;
  const outcome = run(spread);
  assert.deepEqual(texts(outcome), ["true"]);
  assert.equal(outcome.error?.line, 9);
});

test("Windows line ends keep the lines", () => {
  assert.equal(run(`\uFEFFimport D from "decimal.js";\r\n\r\nnull.x;`).error?.line, 3);
});

test("an import without a semicolon ends at its line", () => {
  assert.deepEqual(texts(run(`import Decimal from "decimal.js"\nwms.log(new Decimal(1).plus(1).toString())`)), ["2"]);
});

test("a module the sandbox does not serve is refused at its line", () => {
  for (const module of [
    "lodash",
    "./decimal.js",
    "decimal",
    "DECIMAL.JS",
    "node:fs",
    "",
    "decimal\\x2ejs",
    "__proto__",
  ]) {
    assert.deepEqual(syntax(`// helpers\nimport x from "${module}";\nwms.log(1);`), {
      line: 2,
      message: `Cannot find module '${module}'`,
    });
  }
});

test("an export the module does not have is reported at its import", () => {
  assert.deepEqual(syntax(`import Decimal from "decimal.js";\nimport { x } from "decimal.js";\nwms.log(1);`), {
    line: 2,
    message: "SyntaxError: The requested module 'decimal.js' does not provide an export named 'x'",
  });
});

test("an import that is not one is a syntax error at its line", () => {
  for (const clause of [
    "Decimal from decimal.js",
    "{ a, b",
    "a b from 'wms'",
    "{ a b } from 'wms'",
    "* from 'wms'",
    "a, from 'wms'",
  ]) {
    assert.equal(syntax(`\nimport ${clause};\nwms.log(1);`).line, 2, clause);
  }
  assert.equal(syntax(`import a from "wms";\nimport a from "decimal.js";\nwms.log(1);`).line, 2);
});

test("an imported name is a constant, and the code may take the name for itself", () => {
  assert.match(run(`import D from "decimal.js";\nD = 1;`).error?.message ?? "", /^TypeError: /);
  assert.deepEqual(texts(run(`import D from "decimal.js";\nconst d = 1, E = 2;\n{ const D = 3; wms.log(D); }`)), ["3"]);
});

test("code with imports is strict, code without them is not", () => {
  assert.deepEqual(texts(run(`with ({ a: 1 }) { wms.log(a) }`)), ["1"]);
  assert.match(run(`import D from "decimal.js";\nundeclared = 1;`).error?.message ?? "", /^ReferenceError: /);
});

test("await and return work after imports", () => {
  assert.equal(run(`import D from "decimal.js";\nawait null;\nif (true) return;\nnull.x;`).error, undefined);
});

test("runs do not share a module's state", () => {
  assert.equal(run(`import D from "decimal.js";\nD.set({ precision: 3 });`).error, undefined);
  assert.deepEqual(texts(run(`import D from "decimal.js";\nwms.log(new D(1).div(3).toString());`)), [
    "0.33333333333333333333",
  ]);
});

test("a shared snippet imports as a subscription does", () => {
  const calc = shared("calc", `import D from "decimal.js";\nreturn new D(input.a).plus(1).toString();`, param("a"));
  assert.equal(call("calc", { a: "1.5" }, { snippets: [calc] }).result, "2.5");
  const lodash = shared("calc", `\nimport _ from "lodash";\nreturn 1;`);
  assert.equal(run(`wms.log("ok")`, { snippets: [lodash] }).error, undefined);
  const { error } = run(`\nwms.snippets.calc({})`, { snippets: [lodash] });
  assert.equal(error?.kind, "SYNTAX_ERROR");
  assert.equal(error?.message, "Cannot find module 'lodash'");
  assert.deepEqual(error?.frames, [{ snippet: "calc", line: 2 }, { line: 2 }]);
  const missing = shared("calc", `import D from "decimal.js";\nimport { nope } from "decimal.js";`);
  assert.deepEqual(run(`wms.snippets.calc({})`, { snippets: [missing] }).error?.frames[0], {
    snippet: "calc",
    line: 2,
  });
});

test("an import after code is a syntax error", () => {
  assert.equal(run(`wms.log(1);\nimport D from "decimal.js";`).error?.kind, "SYNTAX_ERROR");
});

test("an import at run time, which WMS does not accept, is told so and never passes in silence", () => {
  for (const code of [
    `await import("decimal.js")`,
    `import ("wms").then(() => wms.log(1))`,
    `try { import("wms") } catch {}`,
  ]) {
    assert.throws(
      () => run(code),
      (error) => error instanceof KitError && /import\(\)/.test(error.message),
      code,
    );
  }
  const words = `// import (goods)\nwms.log("import (3)", 'import(', \`import("\${1}")\`, { import() { return 2 } }.import())`;
  assert.deepEqual(texts(run(words)), [`import (3) import( import("1") 2`]);
});

test("code that only looks like an import has none", () => {
  for (const code of [
    "",
    "importer();",
    `import("wms");`,
    "import.meta;",
    `'use strict';\nimport D from "wms";`,
    `/* import D from "wms"; */`,
  ]) {
    assert.equal(readHeader(code), undefined, code);
  }
});

test("only a call of import() is taken for one", () => {
  for (const code of [
    "const o = { import(x) { return x } }; wms.log(o.import(2))",
    "class A { static async import (x, y = (1)) /* it */ { return x } } wms.log(await A.import(2))",
    "const n = 2; wms.log(n)",
  ]) {
    assert.deepEqual(texts(run(code)), ["2"], code);
  }
  assert.deepEqual(texts(run("wms.log(`a ${`b import(c) ${{ d: 1 }.d}`} import(e)`)")), ["a b import(c) 1 import(e)"]);
  assert.deepEqual(texts(run(`wms.log("a\\"b".replace(/["'\`]/g, "import(x)"), 4 / 2 / 1)`)), ["aimport(x)b 2"]);
  for (const code of [
    `const quote = /"/; import("wms");`,
    "`${import(`wms`)}`",
    "wms.log(...[import(`wms`)])",
    "for (const m of [1]) { } import('wms')",
  ]) {
    assert.throws(() => run(code), KitError, code);
  }
});
