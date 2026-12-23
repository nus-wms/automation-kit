import assert from "node:assert/strict";
import { test } from "node:test";
import { Worker } from "node:worker_threads";
import { run, texts } from "./support.js";

test("the code sees UTC, and the test keeps its own time zone", () => {
  const before = process.env.TZ;
  try {
    process.env.TZ = "Europe/Kyiv";
    const code = `wms.log(new Date(0).getHours(), Intl.DateTimeFormat().resolvedOptions().timeZone)`;
    assert.deepEqual(texts(run(code)), ["0 UTC"]);
    assert.equal(process.env.TZ, "Europe/Kyiv");
    assert.equal(new Date(0).getHours(), 3);
    assert.throws(() => run(`event.get("data.productId.article")`));
    assert.equal(new Date(0).getHours(), 3);
    delete process.env.TZ;
    const own = new Date(0).getHours();
    run(code);
    assert.equal(process.env.TZ, undefined);
    assert.equal(new Date(0).getHours(), own);
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("a worker thread, which cannot change its time zone, is told so", async () => {
  const code = `
    const { parentPort } = require("node:worker_threads");
    import(${JSON.stringify(new URL("./support.js", import.meta.url).href)})
      .then(({ run }) => run("wms.log(1)"))
      .then(() => parentPort.postMessage("ran"), (error) => parentPort.postMessage(error.name + ": " + error.message));`;
  const answer = (zone: string) =>
    new Promise((settle, fail) => {
      process.env.TZ = zone;
      new Date().getHours();
      new Worker(code, { eval: true }).once("message", settle).once("error", fail);
    });
  const before = process.env.TZ;
  try {
    assert.match(String(await answer("Europe/Kyiv")), /^KitError: .*TZ=UTC/);
    assert.equal(await answer("UTC"), "ran");
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("what Node has and WMS does not is not there", () => {
  assert.deepEqual(texts(run(`wms.log(typeof Temporal, "Temporal" in globalThis)`)), ["undefined false"]);
  const code = `
    const names = ["AsyncDisposableStack", "DisposableStack", "SuppressedError", "WebAssembly"];
    wms.log(names.filter((name) => name in globalThis));
    wms.log("captureStackTrace" in Error, "pause" in Atomics, "toTemporalInstant" in Date.prototype);`;
  assert.deepEqual(texts(run(code)), ["[]", "false false false"]);
});

test("a runner that gives tests an environment of their own is told what to do", () => {
  const { env } = process;
  const before = env.TZ;
  env.TZ = "Europe/Kyiv";
  new Date().getHours();
  try {
    // Jest does so.
    process.env = { ...env };
    assert.throws(() => run("wms.log(1)"), {
      name: "KitError",
      message: /^(?!.*worker).*environment.*TZ=UTC/s,
    });
  } finally {
    process.env = env;
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("a syntax error is one in a runner that gives tests global objects of their own", () => {
  const own = globalThis.SyntaxError;
  try {
    globalThis.SyntaxError = class extends Error {} as unknown as SyntaxErrorConstructor;
    const { error } = run("\nconst b = ;");
    assert.deepEqual([error?.kind, error?.line], ["SYNTAX_ERROR", 2]);
  } finally {
    globalThis.SyntaxError = own;
  }
});

test("a rejected promise of the code's own class ends neither the run nor the test runner", async () => {
  const stray: unknown[] = [];
  const hear = (reason: unknown) => stray.push(reason);
  process.on("unhandledRejection", hear);
  try {
    const code = `
      class Job extends Promise { constructor(start) { super(start); wms.log("made"); } }
      Job.reject(new Error("aside"));`;
    assert.deepEqual(texts(run(code)), ["made"]);
    await new Promise((settle) => setImmediate(settle));
  } finally {
    process.off("unhandledRejection", hear);
  }
  assert.deepEqual(stray, []);
});
