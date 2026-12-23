import assert from "node:assert/strict";
import { test } from "node:test";
import { run } from "./support.js";

test("an uncaught error is a script error at its line", () => {
  assert.deepEqual(run(`wms.log(1);\nthrow new Error("bad")`).error, {
    kind: "SCRIPT_ERROR",
    message: "Error: bad",
    line: 2,
    frames: [{ line: 2 }],
    file: "/work/index.js",
  });
});

test("an error in a function of the code is at the line of the function", () => {
  const error = run(`function f(o) {\n  return o.x;\n}\n\n[null].map(f)`).error;
  assert.equal(error?.line, 2);
  assert.match(error?.message ?? "", /^TypeError: /);
});

test("an error of the first line keeps its line, also after an await", () => {
  assert.equal(run(`null.x`).error?.line, 1);
  assert.equal(run(`await null;\n\nnull.x`).error?.line, 3);
});

test("a thrown value that is no error is named", () => {
  assert.equal(run(`throw "x"`).error?.message, "Uncaught x");
  assert.equal(run(`throw undefined`).error?.message, "Uncaught undefined");
  assert.equal(run(`throw { get message() { throw 1 }, toString() { throw 2 } }`).error?.kind, "SCRIPT_ERROR");
});

test("a promise that never settles is an error", () => {
  assert.deepEqual(run(`await new Promise(() => {})`).error, {
    kind: "SCRIPT_ERROR",
    message: "The snippet ended while awaiting a promise that never settled",
    frames: [],
  });
});

test("code that closes the function it runs in is an error", () => {
  const error = run(`}); 1; (function () {`).error;
  assert.equal(error?.kind, "SCRIPT_ERROR");
  assert.equal(error?.message, "The snippet's code closes the function it runs in");
});

test("a syntax error has the author's line", () => {
  for (const [code, line] of [
    [`const a = ;`, 1],
    [`const x = 1;\nconst y = ;`, 2],
    [`if (true) {\n  wms.log(1)`, 3],
  ] as const) {
    const error = run(code).error;
    assert.equal(error?.kind, "SYNTAX_ERROR", code);
    assert.equal(error?.line, line, code);
    assert.deepEqual(error?.frames, [{ line }]);
    assert.match(error?.message ?? "", /^SyntaxError: /);
  }
});

test("no character of the path hides a place", () => {
  for (const folder of ["/work/Проєкт (1) x", "C:\\Users\\Ім'я\\My project", "/work/a:1:2 [b]"]) {
    const error = run(`\nnull.x`, { folder }).error;
    assert.equal(error?.line, 2, folder);
    assert.equal(error?.file, `${folder}/index.js`);
    assert.equal(run(`\nconst a = ;`, { folder }).error?.line, 2, folder);
  }
});

test("a message that looks like a stack does not make a place", () => {
  assert.equal(run(`\n\nthrow new Error("x\\n    at f (/work/index.js:9:9)")`).error?.line, 3);
});

test("code that changed how stacks are written still fails as its own error", () => {
  assert.equal(run(`Error.stackTraceLimit = 0; throw new Error("bad")`).error?.message, "Error: bad");
  assert.equal(run(`Error.prepareStackTrace = () => 5; throw new Error("bad")`).error?.message, "Error: bad");
  assert.equal(run(`const e = new Error("bad"); e.stack = null; throw e`).error?.message, "Error: bad");
});
