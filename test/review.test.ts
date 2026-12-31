import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { loadProject, type Project, type Review } from "../src/index.js";

const COMPANY = readFileSync(new URL("../../test/fixtures/project/.wms/company.json", import.meta.url), "utf8");
const LABEL = "subscriptions/catalog.barcode/label";
const SHARED = "shared/printLabel";

const files: Record<string, string | undefined> = {
  "wms-config.json": '{ "format": 2 }',
  ".wms/company.json": COMPANY,
  [`${LABEL}/subscription.json`]: '{\n  "name": "Label",\n  "event": "catalog.barcode.created"\n}',
  [`${LABEL}/index.js`]: "export default function () {\n  wms.snippets.printLabel({ code: event.data.barcode });\n}\n",
  [`${SHARED}/snippet.json`]: '{ "name": "Print", "params": [{ "name": "code", "type": "STRING", "required": true }] }',
  [`${SHARED}/index.js`]:
    'export default function () {\n  wms.connections["print-server"].post("/labels", { code: input.code });\n}\n',
};

/** A project of the files above, changed by `changes`; an undefined one is not there. */
function project(context: TestContext, changes: typeof files = {}): Project {
  const root = mkdtempSync(join(tmpdir(), "kit-review-"));
  context.after(() => rmSync(root, { recursive: true }));
  for (const [path, text] of Object.entries({ ...files, ...changes })) {
    if (text === undefined) continue;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return loadProject(root);
}

const briefly = ({ problems }: Review): unknown[] => problems.map(({ code, file, line }) => [code, file, line]);

const reading = (...paths: string[]): string =>
  `export default function () {\n${paths.map((path) => `  event.get("${path}");\n`).join("")}}\n`;

test("a project in order has no problems, and all of it is checked", (context) => {
  assert.deepEqual(project(context).review(), { problems: [], unchecked: [] });
});

test("the code of print forms is told as not checked, and a layout alone is not", (context) => {
  const form = (kind: string) => `{ "kind": "${kind}", "name": "Tag", "table": "library.books" }`;
  const folder = "print-forms/library.books/tag";
  const layout = { [`${folder}/form.json`]: form("LAYOUT"), [`${folder}/layout.json`]: "{}" };
  assert.deepEqual(project(context, layout).review(), { problems: [], unchecked: [] });
  for (const files of [
    { ...layout, [`${folder}/calculation.js`]: "return {" },
    { [`${folder}/form.json`]: form("SNIPPET"), [`${folder}/index.js`]: "return {" },
  ]) {
    const { problems, unchecked } = project(context, files).review();
    assert.deepEqual(problems, []);
    assert.deepEqual(
      unchecked.map(({ file, what }) => [file, what]),
      [["print-forms", "the code of print forms"]],
    );
  }
});

test("problems of the structure come alone", (context) => {
  const review = project(context, {
    [`${SHARED}/snippet.json`]: undefined,
    [`${LABEL}/index.js`]: "wms.connections.fax.get('/');",
  }).review();
  assert.deepEqual(briefly(review), [["DescriptorMissing", `${SHARED}/snippet.json`, undefined]]);
});

test("wrong names, paths and calls are told with their files and lines, in order", (context) => {
  const found = project(context, {
    [`${LABEL}/index.js`]: `export default function () {
  event.get("data.productId.articel");
  wms.connections["print-srv"].post("/");
  wms.snippets.printLabel({ kode: 1 });
}
`,
    [`${SHARED}/index.js`]: "\nreturn input.kode;",
  });
  assert.deepEqual(briefly(found.review()), [
    ["UnknownInput", `${SHARED}/index.js`, 2],
    ["UnknownField", `${LABEL}/index.js`, 2],
    ["UnknownConnection", `${LABEL}/index.js`, 3],
    ["MissingParameter", `${LABEL}/index.js`, 4],
    ["UnknownParameter", `${LABEL}/index.js`, 4],
  ]);
  assert.deepEqual(found.check(), found.review().problems);
});

test("without the description the names and paths are left out, and that is told once", (context) => {
  const review = project(context, { ".wms/company.json": undefined }).review();
  assert.deepEqual(review.problems, []);
  const [{ file, what, reason } = { file: "", what: "", reason: "" }, ...more] = review.unchecked;
  assert.deepEqual(more, []);
  assert.equal(file, ".wms/company.json");
  assert.match(what, /paths.*connections.*variables/);
  assert.match(reason, /export the project/);
});

test("without the description the rest is still judged", (context) => {
  const review = project(context, {
    ".wms/company.json": undefined,
    [`${LABEL}/index.js`]: 'event.get("stock.code");\nwms.snippets.none();\nwms.connections.fax.get("/");',
  }).review();
  assert.deepEqual(briefly(review), [
    ["PathOutsideEvent", `${LABEL}/index.js`, 1],
    ["UnknownSnippet", `${LABEL}/index.js`, 2],
  ]);
});

test("a description that cannot be read is one problem, and the code is judged as without it", (context) => {
  const review = project(context, {
    ".wms/company.json": "{",
    [`${LABEL}/index.js`]: 'wms.snippets.none();\nwms.connections.fax.get("/");',
  }).review();
  assert.deepEqual(briefly(review), [
    ["InvalidJson", ".wms/company.json", undefined],
    ["UnknownSnippet", `${LABEL}/index.js`, 1],
  ]);
  assert.deepEqual(review.unchecked, []);
});

test("an event the description does not have is told at the descriptor, once for all its paths", (context) => {
  const review = project(context, {
    [`${LABEL}/subscription.json`]: '{\n  "name": "Label",\n  "event": "catalog.barcode.craeted"\n}',
    [`${LABEL}/index.js`]: reading("data.barcode", "data.anything", "context.userId"),
  }).review();
  assert.deepEqual(review.problems, []);
  const [{ file, line, reason } = { file: "", line: 0, reason: "" }, ...more] = review.unchecked;
  assert.deepEqual([file, line, more], [`${LABEL}/subscription.json`, 3, []]);
  assert.match(reason, /misspelt/);
  assert.match(reason, /export the project again/);
});

test("a path into an object the description does not show is told with its line", (context) => {
  const review = project(context, {
    [`${LABEL}/index.js`]: reading("data.barcode", "context.userId.name"),
  }).review();
  assert.deepEqual(review.problems, []);
  assert.deepEqual(
    review.unchecked.map(({ file, line, what }) => [file, line, what]),
    [[`${LABEL}/index.js`, 3, "context.userId.name"]],
  );
});

test("a shared snippet is what its folder says, whatever the description says of it", (context) => {
  const snippets = [{ code: "gone", name: "Gone", params: [] }];
  const company = JSON.stringify({ ...(JSON.parse(COMPANY) as object), snippets });
  const review = project(context, {
    ".wms/company.json": company,
    [`${LABEL}/index.js`]: "wms.snippets.printLabel({ code: 1 });\nwms.snippets.gone();",
  }).review();
  assert.deepEqual(briefly(review), [["UnknownSnippet", `${LABEL}/index.js`, 2]]);
});

test("a shared snippet whose descriptor lists no parameters takes none", (context) => {
  const review = project(context, { [`${SHARED}/snippet.json`]: '{ "name": "Print" }' }).review();
  assert.deepEqual(briefly(review), [
    ["UnknownInput", `${SHARED}/index.js`, 2],
    ["UnknownParameter", `${LABEL}/index.js`, 2],
  ]);
});

test("no more than a thousand problems are told", (context) => {
  const lines = Array.from({ length: 1100 }, (_, index) => `wms.connections.fax${index}.get("/");`);
  const { problems } = project(context, { [`${LABEL}/index.js`]: lines.join("\n") }).review();
  assert.equal(problems.length, 1000);
  assert.equal(problems[0]?.line, 1);
});

test("a folder with no code has nothing left out", (context) => {
  const only = Object.fromEntries(Object.keys(files).map((path) => [path, undefined]));
  const review = project(context, { ...only, "wms-config.json": '{ "format": 2 }' }).review();
  assert.deepEqual(review, { problems: [], unchecked: [] });
});
