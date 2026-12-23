import assert from "node:assert/strict";
import { test } from "node:test";
import { call, param, run, shared, texts } from "./support.js";

const printLabel = shared(
  "printLabel",
  `return { jobId: input.printer + "/" + input.code };`,
  param("printer"),
  param("code"),
  param("title", "STRING", false),
);

test("a subscription calls a shared snippet and gets its result", () => {
  const outcome = run(`wms.log(wms.snippets.printLabel({ printer: "ZD-01", code: "LOT-2" }).jobId)`, {
    snippets: [printLabel],
  });
  assert.deepEqual(texts(outcome), ["ZD-01/LOT-2"]);
});

test("a shared snippet's log line names it", () => {
  const says = shared("says", `wms.log("inside")`);
  assert.deepEqual(run(`wms.snippets.says(); wms.log("own")`, { snippets: [says] }).logs, [
    { level: "INFO", text: "inside", source: "says" },
    { level: "INFO", text: "own" },
  ]);
});

test("a missing parameter is refused as WMS refuses it", () => {
  const error = run(`\nwms.snippets.printLabel({ printer: "p" })`, { snippets: [printLabel] }).error;
  assert.deepEqual(error, {
    kind: "PARAMETER",
    message: "Shared snippet printLabel needs parameter code",
    line: 2,
    frames: [{ line: 2 }],
    file: "/work/index.js",
    parameter: { code: "MISSING", snippet: "printLabel", parameter: "code" },
  });
});

test("a parameter failure the code caught leaves a later error as it is", () => {
  const code = `try { wms.snippets.printLabel({}) } catch {}\nthrow new Error("own")`;
  const error = run(code, { snippets: [printLabel] }).error;
  assert.equal(error?.kind, "SCRIPT_ERROR");
  assert.equal(error?.parameter, undefined);
});

test("an error inside names every place on the way out", () => {
  const formatCode = shared("formatCode", `const lot = undefined;\nreturn lot.replace("L", "");`);
  const label = shared("printLabel", `\n\n\n\nreturn wms.snippets.formatCode({});`);
  const error = run(`\n\nwms.snippets.printLabel({})`, { snippets: [label, formatCode] }).error;
  assert.deepEqual(error?.frames, [
    { snippet: "formatCode", line: 2 },
    { snippet: "printLabel", line: 5 },
    { line: 3 },
  ]);
  assert.equal(error?.line, 3);
  assert.equal(error?.file, "/work/shared/formatCode/index.js");
});

test("an error five snippets deep names all six places", () => {
  const snippets = [1, 2, 3, 4].map((n) => shared(`s${n}`, `\nreturn wms.snippets.s${n + 1}({});`));
  snippets.push(shared("s5", `const lot = undefined;\nreturn lot.x;`));
  const error = run(`\n\n\nwms.snippets.s1({})`, { snippets }).error;
  assert.deepEqual(error?.frames, [...[5, 4, 3, 2, 1].map((n) => ({ snippet: `s${n}`, line: 2 })), { line: 4 }]);
});

test("a snippet with a syntax error fails only the run that calls it", () => {
  const broken = shared("calc", `const a = 1;\nreturn (;`);
  assert.equal(run(`wms.log("ok")`, { snippets: [broken] }).error, undefined);
  const error = run(`\nwms.snippets.calc({})`, { snippets: [broken] }).error;
  assert.equal(error?.kind, "SYNTAX_ERROR");
  assert.deepEqual(error?.frames, [{ snippet: "calc", line: 2 }, { line: 2 }]);
  assert.equal(error?.line, 2);
  assert.equal(error?.file, "/work/shared/calc/index.js");
});

test("await is a syntax error in a shared snippet", () => {
  assert.equal(run(`wms.snippets.waits({})`, { snippets: [shared("waits", `await 1;`)] }).error?.kind, "SYNTAX_ERROR");
});

test("a shared snippet runs strict and sees no event", () => {
  const peek = shared("peek", `return [typeof event, this === undefined];`);
  assert.deepEqual(call("peek", {}, { snippets: [peek] }).result, ["undefined", true]);
});

test("a shared snippet as the entry checks its input and returns its value", () => {
  const input = { printer: "p", code: "c" };
  assert.deepEqual(call("printLabel", input, { snippets: [printLabel] }).result, { jobId: "p/c" });
  const error = call("printLabel", { code: "c" }, { snippets: [printLabel] }).error;
  assert.equal(error?.kind, "PARAMETER");
  assert.equal(error?.parameter?.parameter, "printer");
  assert.deepEqual(error?.frames, []);
  assert.equal(error?.line, undefined);
});

test("a shared snippet that returns nothing has no result", () => {
  assert.equal("result" in call("none", {}, { snippets: [shared("none", ``)] }), false);
});

test("an endless loop in a shared snippet ends at the limit", () => {
  const spins = shared("spins", `while (true) {}`);
  assert.equal(call("spins", {}, { snippets: [spins], limitMs: 200 }).error?.kind, "LIMIT_EXCEEDED");
});
