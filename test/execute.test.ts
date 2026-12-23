import assert from "node:assert/strict";
import { test } from "node:test";
import { KitError } from "../src/errors.js";
import { execute, type Job, type Outcome } from "../src/run/execute.js";

const event = () => ({ data: { barcode: "4820001234567", productId: "p1" }, context: { offline: false } });

function run(
  code: string,
  job: Partial<Job> & { event?: object; fields?: Extract<Job["entry"], { event: object }>["fields"] } = {},
): Outcome {
  const { event: given, fields, ...rest } = job;
  return execute({
    entry: {
      kind: "subscription",
      source: { file: "/work/index.js", code },
      event: given ?? event(),
      fields: fields ?? {},
    },
    snippets: [],
    variables: {},
    connections: {},
    limitMs: 5000,
    ...rest,
  });
}

const texts = (outcome: Outcome) => outcome.logs.map((line) => line.text);

function kitError(message: RegExp) {
  return (error: unknown) => {
    assert.ok(error instanceof KitError, `not a KitError: ${String(error)}`);
    assert.match(error.message, message);
    return true;
  };
}

test("the log keeps the level and the text as WMS writes them", () => {
  const outcome = run(`wms.log("a", { b: 1 }); console.warn("w"); console.debug([2])`);
  assert.equal(outcome.error, undefined);
  assert.deepEqual(outcome.logs, [
    { level: "INFO", text: 'a {"b":1}' },
    { level: "WARN", text: "w" },
    { level: "DEBUG", text: "[2]" },
  ]);
});

test("the code reads the event and the variables", () => {
  const outcome = run(`wms.log(event.data.barcode, wms.variables.PRINTER)`, { variables: { PRINTER: "P-7" } });
  assert.deepEqual(texts(outcome), ["4820001234567 P-7"]);
});

test("a given field is read by its path", () => {
  const outcome = run(
    `wms.log(event.get("data.productId.article"), event.get("data.barcode"), event.get("data.lotId.name"))`,
    {
      fields: { "data.productId.article": "MP-60" },
    },
  );
  assert.deepEqual(texts(outcome), ["MP-60 4820001234567 null"]);
});

test("a field nobody gave is the test's mistake, whatever the code does with the error", () => {
  const missing = kitError(/data\.productId\.article/);
  assert.throws(() => run(`event.get("data.productId.article")`), missing);
  assert.throws(() => run(`try { event.get("data.productId.article") } catch {} wms.log("on")`), missing);
  assert.throws(() => run(`try { event.get("data.productId.article") } catch {} throw new Error("own")`), missing);
  assert.throws(
    () => run(`try { event.get("data.productId.article") } catch {} while (true) wms.log("on")`, { limitMs: 200 }),
    missing,
  );
});

test("a field the event itself answers is refused before the code runs", () => {
  assert.throws(
    () => run(`throw new Error("ran")`, { fields: { "data.lotId.name": "L-1" } }),
    kitError(/data\.lotId\.name.*null/s),
  );
  assert.throws(() => run(`throw new Error("ran")`, { fields: { "data.barcode": "x" } }), kitError(/data\.barcode/));
});

test("fields may be a function of the path and the data language", () => {
  const asked: unknown[] = [];
  const outcome = run(`event.language("en"); wms.log(event.get("data.productId.name"))`, {
    fields: (path, language) => {
      asked.push([path, language]);
      return "Mug";
    },
  });
  assert.deepEqual(texts(outcome), ["Mug"]);
  assert.deepEqual(asked, [["data.productId.name", "en"]]);
  assert.equal(outcome.language, "en");
});

test("a function of fields that answers nothing or throws is the test's mistake", () => {
  assert.throws(
    () => run(`event.get("data.productId.name")`, { fields: () => undefined }),
    kitError(/data\.productId\.name/),
  );
  const cause = new Error("broken");
  assert.throws(
    () =>
      run(`try { event.get("data.productId.name") } catch {}`, {
        fields: () => {
          throw cause;
        },
      }),
    (error: unknown) => error instanceof KitError && error.cause === cause,
  );
});

test("the data language comes before the first read", () => {
  const outcome = run(`event.get("data.barcode");\nevent.language("en")`);
  assert.equal(
    outcome.error?.message,
    "Error: event.language must come before the first event.get, which fixed this run's data language",
  );
});

test("a path that is not a string is not in the event", () => {
  assert.equal(run(`event.get(1)`).error?.message, 'Error: Field "1" is not in this event');
});

test("neither the test's event nor the next run sees what the code changed", () => {
  const given = event();
  const code = `wms.log(typeof event.data.x, typeof leak); event.data.x = 1; globalThis.leak = 1`;
  assert.deepEqual(texts(run(code, { event: given })), ["undefined undefined"]);
  assert.deepEqual(given, event());
  assert.deepEqual(texts(run(code, { event: given })), ["undefined undefined"]);
});

test("await works, and a run ends when the code is done", () => {
  assert.deepEqual(texts(run(`const n = await Promise.resolve(2); wms.log(n); if (n) return; wms.log("never")`)), [
    "2",
  ]);
});

test("a promise the code left rejected fails neither the run nor the test runner", () => {
  const outcome = run(
    `Promise.reject(new Error("stray")); (async () => { throw new Error("stray") })(); wms.log("done")`,
  );
  assert.equal(outcome.error, undefined);
  assert.deepEqual(texts(outcome), ["done"]);
});

test("the code has nothing of Node", () => {
  const names = ["process", "require", "module", "setTimeout", "fetch", "Buffer", "queueMicrotask", "structuredClone"];
  assert.deepEqual(
    texts(run(names.map((name) => `wms.log(typeof ${name})`).join(";"))),
    names.map(() => "undefined"),
  );
});

test("an endless loop ends at the limit, also one that awaits", () => {
  for (const code of ["while (true) {}", "while (true) await null"]) {
    const outcome = run(`wms.log("start"); ${code}`, { limitMs: 200 });
    assert.equal(outcome.error?.kind, "LIMIT_EXCEEDED", code);
    assert.equal(outcome.error?.limit, "CPU");
    assert.deepEqual(texts(outcome), ["start"]);
  }
});
