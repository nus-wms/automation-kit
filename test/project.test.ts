import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";
import { KitError, loadProject, SnippetError, unreachable } from "../src/index.js";

const FIXTURE = fileURLToPath(new URL("../../test/fixtures/project", import.meta.url));
const LABEL = {
  event: { data: { barcode: "4820001234567", productId: "p1" } },
  fields: { "data.productId.article": "MP-60" },
  variables: { PRINTER: "P-7" },
  connections: { "print-server": { status: 200, json: { jobId: "J-1" } } },
};

function thrown(action: () => unknown): SnippetError {
  let error: unknown;
  assert.throws(action, (caught) => ((error = caught), caught instanceof SnippetError));
  return error as SnippetError;
}

const mistake = (action: () => unknown, ...words: string[]) =>
  assert.throws(action, (error) => {
    assert.ok(error instanceof KitError, inspect(error));
    for (const word of words) assert.ok(error.message.includes(word), `${word} in: ${error.message}`);
    return true;
  });

/** A copy of the fixture to change; `files` are written over it. */
function copy(context: TestContext, files: Record<string, string>): string {
  const directory = mkdtempSync(join(tmpdir(), "kit проєкт (1) "));
  context.after(() => rmSync(directory, { recursive: true }));
  cpSync(FIXTURE, directory, { recursive: true });
  for (const [file, text] of Object.entries(files)) writeFileSync(join(directory, file), text);
  return directory;
}

test("a project is found from a folder inside it", () => {
  assert.equal(loadProject(FIXTURE).root, FIXTURE);
  assert.equal(loadProject(join(FIXTURE, "tests/nested")).root, FIXTURE);
  const before = process.cwd();
  try {
    process.chdir(join(FIXTURE, "shared/printLabel"));
    assert.equal(loadProject().root, FIXTURE);
  } finally {
    process.chdir(before);
  }
});

test("a folder without a project, an unknown key and an unknown code are named with what there is", () => {
  mistake(() => loadProject(tmpdir()), "wms-config.json", tmpdir());
  const project = loadProject(FIXTURE);
  mistake(() => project.subscription("barcode"), '"barcode"', "alarm, barcode-label, broken");
  mistake(() => project.snippet("printlabel"), '"printlabel"', "printLabel, rounded");
});

test("a project of format 1 is told to export again, from a folder inside it too", (context) => {
  const root = copy(context, { "wms-automation.json": '{ "format": 1 }' });
  assert.equal(loadProject(join(root, "shared")).root, root);
  rmSync(join(root, "wms-config.json"));
  mistake(
    () => loadProject(join(root, "shared")),
    root,
    "wms-automation.json",
    "export the project from WMS again",
    "1.x",
  );
});

test("a subscription runs with the shared snippets of the working tree", () => {
  const run = loadProject(FIXTURE).subscription("barcode-label").run(LABEL);
  assert.deepEqual(run.requests[0]?.json, { printer: "P-7", article: "MP-60" });
  assert.deepEqual(run.logs, [{ level: "INFO", text: "sent J-1" }]);
  assert.equal("result" in run, false);
});

test("a shared snippet runs by itself and gives its value", () => {
  const project = loadProject(FIXTURE);
  assert.equal(project.snippet("rounded").run().result, "0.13");
  assert.equal(project.snippet("rounded").run({ input: { value: "2" } }).result, "2.00");
  const { result, requests } = project
    .snippet("printLabel")
    .run({ input: { printer: "P-1", article: "A" }, connections: LABEL.connections });
  assert.equal(result, "J-1");
  assert.equal(requests.length, 1);
});

test("an uncaught error is thrown with its place and what the run did until then", () => {
  const error = thrown(() => loadProject(FIXTURE).subscription("broken").run());
  assert.equal(error.name, "SnippetError");
  assert.match(error.message, /^TypeError: [^\n]+\n {2}at subscriptions\/catalog\.barcode\/broken\/index\.js:2$/);
  assert.match(error.reason, /^TypeError: [^\n]+$/);
  assert.equal(error.kind, "SCRIPT_ERROR");
  assert.equal(error.line, 2);
  assert.deepEqual(error.frames, [{ line: 2 }]);
  assert.equal(error.file, "subscriptions/catalog.barcode/broken/index.js");
  assert.equal(error.logs.length, 1);
  assert.deepEqual(error.requests, []);
  // An editor opens the place from the absolute path.
  assert.ok(error.stack?.includes(`${join(FIXTURE, "subscriptions/catalog.barcode/broken/index.js")}:2`), error.stack);
});

test("an error in a shared snippet names every place on the way", () => {
  const error = thrown(() =>
    loadProject(FIXTURE)
      .subscription("barcode-label")
      .run({ ...LABEL, connections: { "print-server": unreachable("TIMEOUT") } }),
  );
  assert.equal(error.connection, "print-server");
  assert.deepEqual(error.frames, [{ snippet: "printLabel", line: 2 }, { line: 2 }]);
  assert.equal(error.line, 2);
  assert.equal(error.file, "shared/printLabel/index.js");
  assert.ok(error.message.endsWith("\n  at shared/printLabel/index.js:2"), error.message);
  assert.ok(error.stack?.includes(`${join(FIXTURE, "subscriptions/catalog.barcode/barcode-label/index.js")}:2`));
  assert.equal(error.requests.length, 1);

  const refused = thrown(() =>
    loadProject(FIXTURE)
      .subscription("barcode-label")
      .run({ ...LABEL, variables: {} }),
  );
  assert.equal(refused.kind, "SCRIPT_ERROR");
  const parameter = thrown(() => loadProject(FIXTURE).snippet("printLabel").run());
  assert.equal(parameter.kind, "PARAMETER");
  assert.equal(parameter.parameter?.snippet, "printLabel");
});

test("a run cut off by its time limit throws, though nobody knows the place", (context) => {
  const file = "subscriptions/catalog.barcode/broken/index.js";
  const error = thrown(() =>
    loadProject(copy(context, { [file]: "while (true) {}" }))
      .subscription("broken")
      .run({ limitMs: 50 }),
  );
  assert.deepEqual([error.kind, error.limit, error.frames], ["LIMIT_EXCEEDED", "CPU", []]);
  assert.ok(error.message.endsWith(`\n  at ${file}`), error.message);
});

test("an error WMS gives no places for still names the line of the subscription", (context) => {
  const file = "subscriptions/catalog.barcode/broken/index.js";
  const error = thrown(() =>
    loadProject(copy(context, { [file]: '\nJSON.parse("{");' }))
      .subscription("broken")
      .run(),
  );
  assert.deepEqual([error.kind, error.line, error.frames], ["SYNTAX_ERROR", 2, []]);
  assert.ok(error.message.endsWith(`${file}:2`), error.message);
  assert.match(error.stack ?? "", /index\.js:2$/m);
});

test("the kit fills in what the test does not say about the event", () => {
  const alarm = loadProject(FIXTURE).subscription("alarm");
  const seen = (event?: object) => JSON.parse(alarm.run(event && { event }).logs[0]?.text ?? "") as object;
  const filled = {
    eventId: "00000000-0000-0000-0000-000000000001",
    type: "pdt.discrepancy.changed",
    schemaVersion: 1,
    occurredAt: "2026-01-01T00:00:00Z",
    context: { offline: false, dataLanguage: "en" },
    data: {},
  };
  assert.deepEqual(seen(), filled);
  assert.deepEqual(seen({ occurredAt: "2026-05-05T10:00:00Z", context: { offline: true }, data: { a: 1 } }), {
    ...filled,
    occurredAt: "2026-05-05T10:00:00Z",
    context: { offline: true, dataLanguage: "en" },
    data: { a: 1 },
  });
});

test("a source saved by a Windows editor runs, and its lines stay", (context) => {
  const root = copy(context, {
    "subscriptions/catalog.barcode/broken/index.js": '\uFEFFimport D from "decimal.js";\r\nnull.x;\r\n',
    "subscriptions/catalog.barcode/broken/subscription.json":
      '\uFEFF{ "name": "A", "event": "catalog.barcode.created" }',
    "shared/rounded/index.js": "return `a\r\nb`;",
  });
  const project = loadProject(root);
  const error = thrown(() => project.subscription("broken").run());
  assert.equal(error.line, 2);
  assert.ok(error.message.endsWith("index.js:2"));
  // WMS stores the code with line feeds alone.
  assert.equal(project.snippet("rounded").run().result, "a\nb");
});

test("an option the kit does not know, or of a wrong type, is the test's mistake", () => {
  const project = loadProject(FIXTURE);
  const label = project.subscription("barcode-label");
  const run = (options: object) => () => label.run(options);
  mistake(run({ ...LABEL, conections: {} }), '"conections"', "connections");
  mistake(run({ ...LABEL, input: {} }), '"input"');
  mistake(run({ ...LABEL, variables: { PRINTER: 7 } }), '"PRINTER"', "string");
  mistake(run({ ...LABEL, event: "x" }), "event");
  mistake(run({ ...LABEL, event: [] }), "event");
  mistake(run({ ...LABEL, connections: [] }), "connections");
  for (const limitMs of [0, -1, Number.NaN, "5"]) mistake(run({ ...LABEL, limitMs }), "limitMs");
  mistake(() => project.snippet("rounded").run({ event: {} } as object), '"event"', "input");
  mistake(() => project.snippet("rounded").run({ input: 5 } as object), "input");
});

test("a file of the project that cannot be read is named", (context) => {
  const file = "shared/rounded/snippet.json";
  mistake(
    () =>
      loadProject(copy(context, { [file]: "{" }))
        .subscription("alarm")
        .run(),
    file,
  );
  const root = copy(context, {});
  rmSync(join(root, "subscriptions/pdt.discrepancy/alarm/index.js"));
  mistake(() => loadProject(root).subscription("alarm"), "subscriptions/pdt.discrepancy/alarm/index.js");
});

test("one key under two entities is refused, as WMS refuses it", (context) => {
  const root = copy(context, {});
  cpSync(join(root, "subscriptions/pdt.discrepancy/alarm"), join(root, "subscriptions/catalog.barcode/alarm"), {
    recursive: true,
  });
  mistake(
    () => loadProject(root).subscription("alarm"),
    "subscriptions/catalog.barcode/alarm",
    "subscriptions/pdt.discrepancy/alarm",
  );
});

test("a folder without the files of the format is nobody's snippet or subscription, as for WMS", (context) => {
  const root = copy(context, {});
  for (const folder of ["shared/fixtures", "subscriptions/catalog.barcode/alarm"]) {
    mkdirSync(join(root, folder), { recursive: true });
    writeFileSync(join(root, folder, "label.json"), "{}");
  }
  const project = loadProject(root);
  assert.deepEqual(project.check(), []);
  assert.equal(project.subscription("alarm").run().logs.length, 1);
  mistake(() => project.snippet("fixtures"), "it has printLabel, rounded");
});

test("a run may have no time limit, for a debugger", () => {
  const { logs } = loadProject(FIXTURE).subscription("alarm").run({ limitMs: Number.POSITIVE_INFINITY });
  assert.equal(logs.length, 1);
});

test("fields that are neither an object nor a function are the test's mistake", () => {
  const label = loadProject(FIXTURE).subscription("barcode-label");
  for (const fields of [null, "x", 5, []]) mistake(() => label.run({ ...LABEL, fields } as object), "fields");
});
