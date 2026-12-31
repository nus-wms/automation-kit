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

const CARD = "print-forms/library.books/card";
const TAG = "print-forms/library.books/tag";
const LIBRARY = {
  ...(JSON.parse(COMPANY) as object),
  objects: {
    "library.book": {
      fields: [
        { code: "title", type: "TEXT", localized: true },
        { code: "authorId", type: "REFERENCE", target: "library.author" },
        { code: "shelfId", type: "REFERENCE", target: "library.shelf" },
      ],
    },
    "library.author": { fields: [{ code: "name", type: "TEXT" }] },
    "library.loan": {
      fields: [
        { code: "days", type: "NUMBER" },
        { code: "readerId", type: "REFERENCE", target: "library.reader" },
      ],
    },
    "library.hold": { fields: [{ code: "since", type: "DATE" }] },
    "library.reader": {
      fields: [
        { code: "name", type: "TEXT" },
        { code: "townId", type: "REFERENCE", target: "library.town" },
      ],
    },
    "library.town": { fields: [{ code: "name", type: "TEXT" }] },
  },
};
const LISTS = [
  { code: "loans", title: "Loans", object: "library.loan", depth: 1 },
  { code: "holds", title: "Holds", object: "library.hold", depth: 1 },
  { code: "fines", title: "Fines", object: "library.fine", depth: 1 },
];
const tables = (...printTables: object[]): string => JSON.stringify({ ...LIBRARY, printTables });
const BOOKS = tables({ table: "library.books", object: "library.book", lists: LISTS });

const descriptor = (kind: string): string => `{\n  "kind": "${kind}",\n  "name": "Tag",\n  "table": "library.books"\n}`;
const layout = (computed?: unknown): string => JSON.stringify({ format: 1, computed, bands: [] });
const card = (code: string): typeof files => ({
  ".wms/company.json": BOOKS,
  [`${CARD}/form.json`]: descriptor("SNIPPET"),
  [`${CARD}/index.js`]: code,
});
const tag = (code: string | undefined, computed?: unknown): typeof files => ({
  ".wms/company.json": BOOKS,
  [`${TAG}/form.json`]: descriptor("LAYOUT"),
  [`${TAG}/layout.json`]: layout(computed),
  [`${TAG}/calculation.js`]: code,
});
const FORM = `export default function () {
  input.get("title[en]") + input.label("authorId.name");
  input.rows("loans").map((row) => row.field("readerId.name"));
}
`;
/** The subscription of the project reads events the company of these tests does not have. */
const forms = (review: Review): Review => ({
  problems: review.problems,
  unchecked: review.unchecked.filter(({ file }) => !file.startsWith("subscriptions/")),
});

test("print forms in order have no problems, and all of their code is checked", (context) => {
  const computed = [
    { code: "heading", title: "Heading", type: "TEXT", scope: "HEADER" },
    { code: "mark", title: "Mark", type: "TEXT", scope: "PAGE" },
    { code: "weeks", title: "Weeks", type: "NUMBER", scope: "LIST", list: "loans" },
  ];
  const code =
    'return { fields: { heading: 1 }, pages: [{ mark: 1 }], rows: { loans: [{ weeks: input.get("title") }] } };';
  const review = project(context, { ...card(FORM), ...tag(code, computed) }).review();
  assert.deepEqual(forms(review), { problems: [], unchecked: [] });
});

test("what is wrong in the code of a print form is told with its file and line", (context) => {
  const code = `export default function () {
  input.get("titel");
  input.label("authorId.nam");
  input.rows("lones");
  for (const row of input.rows("loans")) row.field("readerId.townId.name");
  wms.connections.fax.get("/");
}
`;
  const review = project(context, { ...card(code), ...tag("\nreturn { fields: { sum: 1 } };", []) }).review();
  assert.deepEqual(briefly(review), [
    ["UnknownField", `${CARD}/index.js`, 2],
    ["UnknownField", `${CARD}/index.js`, 3],
    ["UnknownList", `${CARD}/index.js`, 4],
    ["TooDeep", `${CARD}/index.js`, 5],
    ["UnknownConnection", `${CARD}/index.js`, 6],
    ["ReturnUndeclaredField", `${TAG}/calculation.js`, 2],
  ]);
  assert.match(review.problems[3]?.message ?? "", /follows 2 references.*at most 1/);
  const syntax = project(context, { ...card("\nconst = 1;"), ...tag("const = 1;") }).review();
  assert.deepEqual(briefly(syntax), [
    ["Syntax", `${CARD}/index.js`, 2],
    ["Syntax", `${TAG}/calculation.js`, 1],
  ]);
});

test("a row's path is right when any list the code opens has it", (context) => {
  const code = (path: string): string =>
    `const rows = [...input.rows("loans"), ...input.rows("holds")];\nrows[0].field("${path}");`;
  assert.deepEqual(briefly(project(context, card(code("since"))).review()), []);
  const { problems } = project(context, card(code("until"))).review();
  assert.deepEqual(
    problems.map(({ code, line }) => [code, line]),
    [["UnknownField", 2]],
  );
  assert.match(problems[0]?.message ?? "", /"loans", "holds".*"until"/);
});

test("a table WMS does not print is told at the descriptor, and the code is not judged", (context) => {
  const other = tables({ table: "library.readers", object: "library.reader", lists: [] });
  const changes = { ...card('input.get("nothing");'), ...tag(undefined), ".wms/company.json": other };
  const review = project(context, changes).review();
  assert.deepEqual(briefly(review), [
    ["SnippetTableUnsupported", `${CARD}/form.json`, 4],
    ["LayoutTableUnsupported", `${TAG}/form.json`, 4],
  ]);
  assert.match(review.problems[0]?.message ?? "", /library\.books.*library\.readers.*export the project again/s);
});

test("with a description older than print forms their tables are told as not checked", (context) => {
  const changes = {
    ...card(FORM),
    ...tag("return { fields: { sum: 1 } };"),
    ".wms/company.json": JSON.stringify(LIBRARY),
  };
  const { problems, unchecked } = forms(project(context, changes).review());
  assert.deepEqual(
    problems.map(({ code }) => code),
    ["ReturnUndeclaredField"],
  );
  assert.deepEqual(
    unchecked.map(({ file, line }) => [file, line]),
    [
      [`${CARD}/form.json`, 4],
      [`${TAG}/form.json`, 4],
    ],
  );
  assert.match(unchecked[0]?.reason ?? "", /export the project/);
});

test("without the description a project of print forms alone tells it once", (context) => {
  const only = Object.fromEntries(Object.keys(files).map((path) => [path, undefined]));
  const changes = { ...only, "wms-config.json": '{ "format": 2 }', ...card(FORM), ".wms/company.json": undefined };
  const { problems, unchecked } = project(context, changes).review();
  assert.deepEqual([problems, unchecked.map(({ file }) => file)], [[], [".wms/company.json"]]);
});

test("the fields of an object the user may not read are told as not checked", (context) => {
  const hidden = tables({ table: "library.books", object: "library.secret", lists: LISTS });
  const header = forms(project(context, { ...card(FORM), ".wms/company.json": hidden }).review());
  assert.deepEqual(header.problems, []);
  assert.deepEqual(
    header.unchecked.map(({ file, line }) => [file, line]),
    [[`${CARD}/form.json`, 4]],
  );
  const row = 'input.rows("fines");\ninput.rows("loans")[0].field("sum");';
  const { problems, unchecked } = forms(project(context, card(row)).review());
  assert.deepEqual(problems, []);
  assert.deepEqual(
    unchecked.map(({ file, line, what }) => [file, line, what]),
    [[`${CARD}/index.js`, 2, "sum"]],
  );
  assert.match(unchecked[0]?.reason ?? "", /fines/);
});

test("what a calculation returns is not checked when the layout declares it in a way the kit does not know", (context) => {
  const code = "return { fields: { sum: 1 } };";
  for (const computed of [
    {},
    [1],
    [{ code: "sum" }],
    [{ code: "sum", scope: "BAND" }],
    [{ code: "sum", scope: "LIST" }],
  ]) {
    const { problems, unchecked } = forms(project(context, tag(code, computed)).review());
    assert.deepEqual(problems, []);
    assert.deepEqual(
      unchecked.map(({ file }) => file),
      [`${TAG}/layout.json`],
      JSON.stringify(computed),
    );
  }
  for (const computed of [undefined, null]) {
    assert.deepEqual(briefly(project(context, tag(code, computed)).review()), [
      ["ReturnUndeclaredField", `${TAG}/calculation.js`, 1],
    ]);
  }
});
