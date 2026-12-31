import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { inspect } from "node:util";
import { KitError, loadProject, type Project, SnippetError } from "../src/index.js";

const CARD = "print-forms/library.books/card";
const TAG = "print-forms/library.books/tag";

/** A project with a form of each kind: `card` is printed by code, `tag` by a layout with a calculation. */
function project(context: TestContext, files: Record<string, string>): Project {
  const root = mkdtempSync(join(tmpdir(), "kit print form "));
  context.after(() => rmSync(root, { recursive: true }));
  const all = {
    "wms-config.json": '{ "format": 2 }',
    [`${CARD}/form.json`]: '{ "kind": "SNIPPET", "name": "Reader\'s card", "table": "library.books" }',
    [`${TAG}/form.json`]: '{ "kind": "LAYOUT", "name": "Shelf tag", "table": "library.books" }',
    [`${TAG}/layout.json`]: "{}",
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return loadProject(root);
}

const card = (context: TestContext, code: string, files: Record<string, string> = {}) =>
  project(context, { ...files, [`${CARD}/index.js`]: code }).printForm("card");
const tag = (context: TestContext, code: string, files: Record<string, string> = {}) =>
  project(context, { ...files, [`${TAG}/calculation.js`]: code }).printForm("tag");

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

test("a form reads its print data and sends a request", (context) => {
  const code = `export default function () {
  wms.connections["print-server"].post("/cards", {
    title: input.get("title"),
    state: input.label("state"),
    readers: input.rows("loans").map((row) => row.field("readerId.name") + ", " + row.label("state")),
    shelves: input.pages.map((page) => page.code),
    copies: input.copies,
    by: input.user.name,
    form: input.form.id,
    language: input.language,
  });
  return "dropped";
}`;
  const run = card(context, code).run({
    fields: { title: "Dune" },
    labels: { state: "On loan" },
    lists: { loans: [{ fields: { "readerId.name": "Ann" }, labels: { state: "Late" } }] },
    pages: [{ code: "B-1" }, { code: "B-2" }],
    copies: 2,
    user: { id: "u-1", name: "Olha" },
    form: { id: "f-1" },
    language: "en",
    connections: { "print-server": {} },
  });
  assert.deepEqual(run.requests[0]?.json, {
    title: "Dune",
    state: "On loan",
    readers: ["Ann, Late"],
    shelves: ["B-1", "B-2"],
    copies: 2,
    by: "Olha",
    form: "f-1",
    language: "en",
  });
  assert.equal("result" in run, false);
});

test("what the test leaves out of the print data has a default", (context) => {
  const form = card(
    context,
    "wms.log([input.pages, input.copies, input.language, input.form.name, typeof input.user.name, typeof event]);",
  );
  const [first, second] = [form.run(), form.run({ pages: [], language: null })].map(({ logs }) => logs[0]?.text);
  assert.equal(first, JSON.stringify([[{}], 1, null, "Reader's card", "string", "undefined"]));
  assert.equal(second, first);
});

test("a form calls the shared snippets of the working tree", (context) => {
  const files = {
    "shared/shelf/snippet.json":
      '{ "name": "Shelf", "params": [{ "name": "code", "type": "STRING", "required": true }] }',
    "shared/shelf/index.js": 'export default function () {\n  return "shelf " + input.code;\n}\n',
  };
  const run = card(context, 'wms.log(wms.snippets.shelf({ code: input.get("code") }));', files).run({
    fields: { code: "B-1" },
  });
  assert.equal(run.logs[0]?.text, "shelf B-1");
});

test("a calculation answers its value, whichever way its code is written", (context) => {
  const fields = { price: 12 };
  const value = '{ fields: { total: input.get("price") * 2 } }';
  for (const code of [
    `return ${value};`,
    `export default function () {\n  return ${value};\n}`,
    `export default async () => (${value});`,
    `return await Promise.resolve(${value});`,
  ]) {
    assert.deepEqual(tag(context, code).run({ fields }).result, { fields: { total: 24 } }, code);
  }
  assert.equal("result" in tag(context, "export default function () {}").run(), false);
});

test("a value of a calculation that cannot be written fails the run", (context) => {
  for (const code of ["return 1n;", 'return { toJSON() { throw new Error("no"); } };']) {
    assert.equal(thrown(() => tag(context, code).run()).kind, "SCRIPT_ERROR", code);
  }
  const endless = tag(context, "return { toJSON() { while (true) {} } };");
  assert.equal(thrown(() => endless.run({ limitMs: 100 })).kind, "LIMIT_EXCEEDED");
});

test("a calculation calls no connection, whatever its name", (context) => {
  const files = {
    "shared/send/snippet.json": '{ "name": "Send" }',
    "shared/send/index.js": 'export default function () {\n  return wms.connections.chat.get("/").status;\n}\n',
  };
  const refused = (code: string) => thrown(() => tag(context, code, files).run());
  const own = refused('return wms.connections["print-server"].get("/").status;');
  assert.deepEqual([own.kind, own.connection, own.requests], ["SCRIPT_ERROR", "print-server", []]);
  assert.match(own.reason, /cannot call connections/);
  const inner = refused("\nreturn wms.snippets.send();");
  assert.deepEqual([inner.connection, inner.file, inner.line], ["chat", "shared/send/index.js", 2]);
  assert.equal(refused('return { get a() { return wms.connections.chat.get("/"); } };').connection, "chat");
});

test("a value the test does not give is a mistake of the test", (context) => {
  const given = {
    fields: { title: "Dune" },
    labels: { state: "On loan" },
    lists: { loans: [{ fields: { day: 1 }, labels: { state: "Late" } }], copies: [{ fields: { shelf: "A" } }] },
  };
  const run = (code: string) => () => card(context, code).run(given);
  mistake(run('input.get("author");'), 'input.get("author")', 'fields: { "author": … }');
  mistake(run('input.label("title");'), 'input.label("title")', 'labels: { "title": … }');
  mistake(run('input.rows("holds");'), 'input.rows("holds")', 'lists: { "holds": [ … ] }, [] when');
  mistake(run('input.rows("loans")[0].field("shelf");'), 'field("shelf")', '"loans"');
  mistake(run('input.rows("copies")[0].label("state");'), 'label("state")', '"copies"');
  mistake(() => tag(context, 'return { fields: { a: input.get("author") } };').run(given), "author");
});

test("a value WMS would not collect is not there, though the test gives it", (context) => {
  const given = {
    fields: { title: "Dune" },
    labels: { state: "On loan" },
    lists: { loans: [{ fields: { days: 3 }, labels: { state: "Late" } }] },
  };
  const run = (code: string) => () => card(context, code).run(given);
  mistake(run('const { get } = input;\nget("title");'), "WMS", 'input.get("title")', "before the run");
  mistake(run('input?.get("title");'), 'input.get("title")', "before the run");
  mistake(run('const data = input;\ndata.get("title");'), 'input.get("title")', "before the run");
  mistake(run('const path = "title";\ninput.get(path);'), 'input.get("title")', "before the run");
  mistake(run('const { label } = input;\nlabel("state");'), 'input.label("state")', "before the run");
  mistake(run('const { rows } = input;\nrows("loans");'), 'input.rows("loans")', "before the run");
  mistake(run('input.rows("loans").map(({ field }) => field("days"));'), '.field("days")', '"loans"', "before the run");
  mistake(run('input.rows("loans").map(({ label }) => label("state"));'), '.label("state")', "before the run");
  // A field read by its value is no label, and a label no value.
  mistake(run('input.label("title");'), 'labels: { "title": … }');
  // The code may catch it, as in WMS.
  const caught = card(context, 'const { get } = input;\ntry { get("title"); } catch { wms.log("none"); }').run(given);
  assert.equal(caught.logs[0]?.text, "none");
  assert.doesNotThrow(run('input.rows("loans")[0].field("days") + input.get("title") + input.label("state");'));
});

test("a field that only another list has is told as one WMS fails on", (context) => {
  const lists = { loans: [{ fields: { days: 3 } }], holds: [{ fields: { since: "2026-03-05" } }] };
  const code = 'for (const row of [...input.rows("loans"), ...input.rows("holds")]) row.field("days");';
  mistake(() => card(context, code).run({ lists }), 'field("days")', '"holds"', "the list has no such field");
});

test("an empty value is null, and an error of input the code catches stays with it", (context) => {
  const empty = card(context, 'wms.log(String(input.get("author")));').run({ fields: { author: null } });
  assert.equal(empty.logs[0]?.text, "null");
  const caught = card(context, 'try { input.get("author"); } catch (error) { wms.log(error.message); }').run();
  assert.equal(caught.logs[0]?.text, 'Field "author" is not in this print\'s input');
});

test("options of a wrong name or shape are the test's mistake", (context) => {
  const form = card(context, "");
  const run = (options: object) => () => form.run(options);
  mistake(run({ event: {} }), '"event"', "lists");
  mistake(run({ fields: [] }), "fields");
  mistake(run({ fields: { size: 1n } }), "JSON");
  mistake(run({ labels: { state: 5 } }), "labels", '"state"');
  mistake(run({ lists: { loans: {} } }), '"loans"', "list");
  mistake(run({ lists: { loans: ["Ann"] } }), '"loans"');
  mistake(run({ lists: { loans: [{ field: {} }] } }), '"loans"', '"field"', "fields, labels");
  mistake(run({ pages: {} }), "pages");
  mistake(run({ pages: [{ code: 5 }] }), "pages", '"code"');
  for (const copies of [0, 1.5]) mistake(run({ copies }), `copies is ${copies}`);
  mistake(run({ copies: "2" }), "copies is a string");
  mistake(() => form.run(null as never), "null");
  mistake(() => tag(context, "").run(null as never), "null");
  mistake(run({ user: { login: "a" } }), "user", '"login"', "id, name");
  mistake(run({ form: { name: 5 } }), "form.name");
  mistake(run({ language: 5 }), "language");
  mistake(run({ limitMs: 0 }), "limitMs");
  mistake(() => tag(context, "").run({ connections: {} }), "connections", "calculation");
});

test("a form that is not there, or has nothing to run, is named", (context) => {
  const forms = project(context, { [`${CARD}/index.js`]: "" });
  mistake(() => forms.printForm("cards"), '"cards"', "card, tag");
  mistake(() => forms.printForm("tag"), `${TAG}/calculation.js`);
  const twice = project(context, {
    [`${CARD}/index.js`]: "",
    "print-forms/library.readers/card/form.json": "{}",
  });
  mistake(() => twice.printForm("card"), CARD, "print-forms/library.readers/card");
});

test("an error names the file and the line of the form's code", (context) => {
  const error = thrown(() => tag(context, "const a = 1;\n\nnull.x;").run());
  assert.deepEqual([error.file, error.line], [`${TAG}/calculation.js`, 3]);
  assert.ok(error.message.endsWith(`\n  at ${TAG}/calculation.js:3`), error.message);
  const late = thrown(() => card(context, "\nJSON.parse('{');").run());
  assert.deepEqual([late.file, late.line], [`${CARD}/index.js`, 2]);
});
