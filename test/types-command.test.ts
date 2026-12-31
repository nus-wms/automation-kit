import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadProject } from "../src/index.js";
import { compile, errorsOf, installed, KIT, wrongLines } from "./compile.js";

const CLI = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const LABEL = "subscriptions/catalog.barcode/label";
const PRINT = "shared/printLabel";

const code = (kind: string): string => readFileSync(join(KIT, `test/fixtures/types/company/${kind}.js`), "utf8");
const CARD = "print-forms/library.books/card";
const TAG = "print-forms/library.books/tag";
const field = (name: string, type = "TEXT", more: object = {}): object => ({ code: name, title: name, type, ...more });
const reference = (name: string, target: string): object => field(name, "REFERENCE", { target });

/** What `test/fixtures/types/company/company.d.ts` declares by hand. */
const COMPANY = {
  format: 1,
  dataLanguages: ["de", "en"],
  events: [{ key: "catalog.barcode.created", title: "Barcode created", schemaVersion: 1, object: "event" }],
  objects: {
    event: { fields: [field("context", "OBJECT", { target: "context" }), field("data", "OBJECT", { target: "data" })] },
    context: { fields: [reference("userId", "user"), field("offline", "BOOLEAN")] },
    data: {
      fields: [
        field("barcode"),
        reference("productId", "product"),
        reference("containerId", "container"),
        field("size", "OBJECT", { target: "size" }),
      ],
    },
    product: {
      fields: [
        field("article"),
        field("name", "TEXT", { localized: true }),
        reference("parentId", "product"),
        field("attributes.color", "ENUM", { attribute: true, label: "name", localized: true }),
        field("attributes.mass", "DECIMAL", { attribute: true }),
      ],
    },
    container: {
      fields: [
        field("code"),
        field("documentId", "REFERENCE", {
          targets: [
            { when: "RECEIPT", object: "receipt" },
            { when: "ORDER", object: "order" },
          ],
        }),
        field("size", "OBJECT", { target: "size" }),
      ],
    },
    receipt: { fields: [field("number")] },
    size: { fields: [field("height", "DECIMAL")] },
  },
  connections: ["chat", "print-server"],
  variables: ["PRINTER"],
  snippets: [],
};

const files: Record<string, string | undefined> = {
  "wms-config.json": '{ "format": 2 }',
  ".wms/company.json": JSON.stringify(COMPANY),
  [`${LABEL}/subscription.json`]: '{ "name": "Label", "event": "catalog.barcode.created" }',
  [`${LABEL}/index.js`]: code("subscription"),
  [`${PRINT}/snippet.json`]: JSON.stringify({
    name: "Print a label",
    description: "Returns the job.",
    params: [
      { name: "code", type: "STRING", required: true, description: "The code to print." },
      { name: "order", type: "OBJECT", required: false },
      { name: "copies", type: "NUMBER", required: false },
    ],
  }),
  [`${PRINT}/index.js`]: code("snippet"),
  "shared/report/snippet.json": '{ "name": "Report" }',
  "shared/report/index.js": "export default function () {\n  return 1;\n}\n",
};

/** A project of the files above, changed by `changes`; an undefined one is not there. */
function project(context: TestContext, changes: typeof files = {}): string {
  const root = installed(context);
  write(root, { ...files, ...changes });
  return root;
}

function write(root: string, contents: typeof files): void {
  for (const [path, text] of Object.entries(contents)) {
    if (text === undefined) continue;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

function types(root: string): { status: number | null; out: string; err: string } {
  const { status, stdout, stderr } = spawnSync(process.execPath, [CLI, "types", root], { encoding: "utf8" });
  return { status, out: stdout, err: stderr };
}

/** Writes the types, which leaves nothing open, and answers what the compiler finds by them. */
function errors(root: string): Record<string, number[]> {
  assert.deepEqual(types(root), { status: 0, out: "The types are in .wms/types.\n", err: "" });
  return errorsOf(compile(root, "-b", ".wms/types/tsconfig.json"));
}

const written = (root: string): string[] => readdirSync(join(root, ".wms/types")).sort();

const right = "export default function () {\n  wms.log(1);\n}\n";
const reading = (path: string): string => `export default function () {\n  event.get("${path}");\n}\n`;

test("there is a project for each event the code handles and for each shared snippet", (context) => {
  const root = project(context);
  types(root);
  assert.deepEqual(written(root), [
    ".gitignore",
    "company.d.ts",
    "event.catalog.barcode.created.d.ts",
    "event.catalog.barcode.created.json",
    "snippet.printLabel.d.ts",
    "snippet.printLabel.json",
    "snippet.report.d.ts",
    "snippet.report.json",
    "tsconfig.json",
  ]);
  assert.match(readFileSync(join(root, ".wms/types/.gitignore"), "utf8"), /^\*$/m);
});

test("the compiler finds what is wrong by the written types, and nothing else", (context) => {
  assert.deepEqual(errors(project(context)), {
    [`${LABEL}/index.js`]: wrongLines(code("subscription")),
    [`${PRINT}/index.js`]: wrongLines(code("snippet")),
  });
});

test("the types and the check agree on every path", (context) => {
  const root = project(context);
  const lines = code("subscription").split("\n");
  const isPath = (line = 0): boolean => (lines[line - 1] ?? "").includes("event.get(");
  const checked = loadProject(root)
    .review()
    .problems.filter(({ file, line }) => file.startsWith(LABEL) && isPath(line));
  assert.deepEqual(
    checked.map(({ line }) => line),
    wrongLines(code("subscription")).filter(isPath),
  );
});

test("two subscriptions to one event share a project, and an own field of the event has no language", (context) => {
  const other = "subscriptions/catalog.barcode/other";
  const objects = { ...COMPANY.objects, data: { fields: [field("note", "TEXT", { localized: true })] } };
  const root = project(context, {
    ".wms/company.json": JSON.stringify({ ...COMPANY, objects }),
    [`${LABEL}/index.js`]: reading("data.note"),
    [`${other}/subscription.json`]: files[`${LABEL}/subscription.json`],
    [`${other}/index.js`]: reading("data.note[en]"),
    [`${PRINT}/index.js`]: right,
  });
  assert.deepEqual(errors(root), { [`${other}/index.js`]: [2] });
});

test("the author reads the descriptions of a snippet and its parameters in the editor", (context) => {
  const root = project(context);
  types(root);
  const text = readFileSync(join(root, ".wms/types/company.d.ts"), "utf8");
  assert.match(text, /Print a label/);
  assert.match(text, /Returns the job\./);
  assert.match(text, /The code to print\./);
});

test("a second run leaves nothing of a snippet that is gone", (context) => {
  const root = project(context, { [`${LABEL}/index.js`]: right, [`${PRINT}/index.js`]: right });
  assert.deepEqual(errors(root), {});
  rmSync(join(root, "shared/report"), { recursive: true });
  assert.deepEqual(errors(root), {});
  assert.deepEqual(
    written(root).filter((name) => name.includes("report")),
    [],
  );
});

test("a folder .wms/types of the author is kept", (context) => {
  const root = project(context);
  write(root, { ".wms/types/mine.d.ts": "declare var mine: 1;", ".wms/types/.gitignore": "*\n" });
  const { status, out, err } = types(root);
  assert.deepEqual([status, out], [2, ""]);
  assert.match(err, /\.wms\/types/);
  assert.doesNotMatch(err, /\n\s+at /);
  assert.deepEqual(written(root), [".gitignore", "mine.d.ts"]);
});

test("an empty .wms/types is taken, a file of that name is not", (context) => {
  const root = project(context);
  mkdirSync(join(root, ".wms/types"));
  assert.equal(types(root).status, 0);
  const other = project(context, { ".wms/types": "mine" });
  assert.equal(types(other).status, 2);
  assert.equal(readFileSync(join(other, ".wms/types"), "utf8"), "mine");
});

const wild = `export default function () {
  event.get("data.anything.at.all");
  wms.connections.anything.get("/");
  wms.variables.ANYTHING.trim();
  event.data.anything;
}
`;

for (const [what, description, told] of [
  ["no description", undefined, /\.wms\/company\.json {2}.*export the project/],
  ["a broken description", "{", /\.wms\/company\.json {2}.*not JSON/],
] as const) {
  test(`with ${what} the names and paths stay open, and the snippets are known`, (context) => {
    const root = project(context, {
      ".wms/company.json": description,
      [`${LABEL}/index.js`]: `${wild}wms.snippets.report({ day: 1 });\n`,
      [`${PRINT}/index.js`]: right,
    });
    const { status, out, err } = types(root);
    assert.deepEqual([status, err], [0, ""]);
    assert.match(out, /^The types are in \.wms\/types\.\n\nLeft open:\n/);
    assert.match(out, told);
    assert.deepEqual(errorsOf(compile(root, "-b", ".wms/types")), { [`${LABEL}/index.js`]: [7] });
  });
}

test("an event the description does not have leaves its paths open and is told", (context) => {
  const root = project(context, {
    [`${LABEL}/subscription.json`]: '{ "name": "Label", "event": "catalog.lot.created" }',
    [`${LABEL}/index.js`]: `${reading("data.anything")}wms.connections.anything.get("/");\n`,
    [`${PRINT}/index.js`]: right,
  });
  const { status, out } = types(root);
  assert.equal(status, 0);
  assert.match(out, /catalog\.lot\.created/);
  assert.deepEqual(errorsOf(compile(root, "-b", ".wms/types")), { [`${LABEL}/index.js`]: [4] });
});

test("a snippet and a subscription with broken descriptors are told and left open", (context) => {
  const root = project(context, {
    [`${LABEL}/subscription.json`]: "{",
    [`${LABEL}/index.js`]: "nothing.is.judged;\n",
    [`${PRINT}/snippet.json`]: '{ "name": "Print", "params": [{ "name": "code" }] }',
    [`${PRINT}/index.js`]: "export default function () {\n  wms.snippets.printLabel({ any: input.any });\n}\n",
  });
  const { status, out } = types(root);
  assert.equal(status, 0);
  assert.match(out, new RegExp(`${LABEL}/subscription\\.json:1 {2}\\S`));
  assert.match(out, new RegExp(`${PRINT}/snippet\\.json:1 {2}\\S`));
  assert.equal(compile(root, "-b", ".wms/types"), "");
});

test("an event key that is no file name writes nothing outside and is told", (context) => {
  const events = [{ key: "../../x", object: "event" }];
  const root = project(context, {
    ".wms/company.json": JSON.stringify({ ...COMPANY, events }),
    [`${LABEL}/subscription.json`]: '{ "name": "Label", "event": "../../x" }',
    [`${PRINT}/index.js`]: right,
  });
  const { status, out } = types(root);
  assert.equal(status, 0);
  assert.match(out, new RegExp(`${LABEL}/subscription\\.json.*\\.\\./\\.\\./x`));
  assert.deepEqual(
    written(root).filter((name) => name.startsWith("event")),
    [],
  );
  assert.equal(existsSync(join(root, "x.json")), false);
  assert.equal(compile(root, "-b", ".wms/types"), "");
});

test("no text of the description or a descriptor breaks the types", (context) => {
  const odd = '*/ " \\ ` ${1} \n \u2028 \ud83d declare';
  const fields = [field("__proto__"), field(odd), field("constructor"), field("twice"), field("twice", "DATE")];
  const description = {
    ...COMPANY,
    dataLanguages: ["en", odd],
    objects: { ...COMPANY.objects, data: { fields }, [odd]: { fields } },
    connections: ["chat", "__proto__", odd],
    variables: ["PRINTER", odd],
  };
  const text = '*/ " declare \\n @param';
  const root = project(context, {
    ".wms/company.json": JSON.stringify(description),
    [`${LABEL}/index.js`]: `export default function () {
  event.get("data.__proto__");
  event.get("data.constructor");
  event.get("data.twice");
  event.get("data.barcode"); // error
}
`,
    [`${PRINT}/snippet.json`]: JSON.stringify({
      name: text,
      description: "first\nsecond */ third",
      params: [{ name: "code", type: "ARRAY", required: false, description: text }],
    }),
    [`${PRINT}/index.js`]: "export default function () {\n  return input.code.length;\n}\n",
  });
  assert.deepEqual(errors(root), { [`${LABEL}/index.js`]: [5] });
});

test("a project with no code has types too", (context) => {
  const none = Object.fromEntries(Object.keys(files).map((path) => [path, undefined]));
  const root = project(context, { ...none, "wms-config.json": '{ "format": 2 }' });
  assert.equal(types(root).status, 0);
  assert.equal(compile(root, "-b", ".wms/types"), "");
});

// Windows has no such rights, and root reads everything.
const canForbid = process.platform !== "win32" && process.getuid?.() !== 0;

test("a file the user may not read is told and does not fail an install", { skip: !canForbid }, (context) => {
  const root = project(context);
  chmodSync(join(root, `${PRINT}/snippet.json`), 0);
  const { status, out, err } = types(root);
  assert.deepEqual([status, err], [0, ""]);
  assert.match(out, new RegExp(`Left open:\n${PRINT}/snippet\\.json {2}.*cannot be read`));
  assert.equal(compile(root, "-b", ".wms/types"), "");
});

test("a linked folder, which WMS does not read, is told", (context) => {
  const root = project(context, { "elsewhere/snippet.json": '{ "name": "Elsewhere" }', "elsewhere/index.js": right });
  symlinkSync(join(root, "elsewhere"), join(root, "shared/linked"), "junction");
  symlinkSync(join(root, "elsewhere/snippet.json"), join(root, "shared/README.md"));
  const { status, out } = types(root);
  assert.equal(status, 0);
  assert.match(out, /Left open:\nshared\/linked {2}\S/);
  assert.doesNotMatch(out, /README/);
});

const PRINTED = {
  ...COMPANY,
  printTables: [
    {
      table: "library.books",
      object: "product",
      lists: [
        { code: "places", title: "Places", object: "container", depth: 4 },
        { code: "notes", title: "Notes", object: "note", depth: 4 },
      ],
    },
  ],
};
const formOf = (kind: string, table = "library.books"): string => JSON.stringify({ kind, name: "Form", table });
const calculation = `export default function () {
  input.rows("places").map((row) => row.field("size.height"));
  input.get("articel"); // error
}
`;
const printing: typeof files = {
  ".wms/company.json": JSON.stringify(PRINTED),
  [`${LABEL}/index.js`]: right,
  [`${PRINT}/index.js`]: right,
  [`${CARD}/form.json`]: formOf("SNIPPET"),
  [`${CARD}/index.js`]: code("form"),
  [`${TAG}/form.json`]: formOf("LAYOUT"),
  [`${TAG}/layout.json`]: "{}",
  [`${TAG}/calculation.js`]: calculation,
};

test("the code of all forms of a table shares a project, and the compiler finds what is wrong in it", (context) => {
  const root = project(context, printing);
  assert.deepEqual(errors(root), {
    [`${CARD}/index.js`]: wrongLines(code("form")),
    [`${TAG}/calculation.js`]: wrongLines(calculation),
  });
  assert.deepEqual(
    written(root).filter((name) => /^print\..*\.ts$/.test(name)),
    ["print.library.books.d.ts"],
  );
});

test("the types and the check agree on every path and list of a print form", (context) => {
  const lines = code("form").split("\n");
  // A row's path is right by any list the code opens, and the description does not show one of them.
  const isOfInput = (line = 0): boolean => /^ *input\.(get|label|rows)\("[^"]*"\);/.test(lines[line - 1] ?? "");
  const { problems } = loadProject(project(context, printing)).review();
  assert.deepEqual(
    problems.filter(({ file, line }) => file.startsWith(CARD) && isOfInput(line)).map(({ line }) => line),
    wrongLines(code("form")).filter(isOfInput),
  );
});

const open =
  'export default function () {\n  input.get("any.thing") + input.rows("any")[0].field("any");\n  input.anything;\n}\n';
for (const [what, changes, told] of [
  ["no description", { ".wms/company.json": undefined }, /\.wms\/company\.json {2}.*export the project/],
  [
    "a description older than print forms",
    { ".wms/company.json": JSON.stringify(COMPANY) },
    /card\/form\.json:1 {2}.*library\.books.*export the project/,
  ],
  [
    "a table WMS does not print",
    { [`${CARD}/form.json`]: formOf("SNIPPET", "library.readers") },
    /card\/form\.json:1 {2}.*library\.readers/,
  ],
  [
    "a table whose object the user may not read",
    {
      ".wms/company.json": JSON.stringify({
        ...PRINTED,
        printTables: [
          {
            table: "library.books",
            object: "secret",
            lists: [{ code: "any", title: "Any", object: "secret", depth: 4 }],
          },
        ],
      }),
    },
    /card\/form\.json:1 {2}.*library\.books.*may not read/,
  ],
] as [string, typeof files, RegExp][]) {
  test(`with ${what} any path of a print form is taken, and that is told`, (context) => {
    const root = project(context, {
      ...printing,
      [`${CARD}/index.js`]: open,
      [`${TAG}/form.json`]: undefined,
      [`${TAG}/layout.json`]: undefined,
      [`${TAG}/calculation.js`]: undefined,
      ...changes,
    });
    const { status, out } = types(root);
    assert.equal(status, 0);
    assert.match(out, told);
    assert.deepEqual(errorsOf(compile(root, "-b", ".wms/types")), { [`${CARD}/index.js`]: [3] });
  });
}

test("a table that is no file name writes nothing outside and is told", (context) => {
  const root = project(context, { ...printing, [`${CARD}/form.json`]: formOf("SNIPPET", "../../x") });
  const { status, out } = types(root);
  assert.equal(status, 0);
  assert.match(out, new RegExp(`${CARD}/form\\.json:1 .*\\.\\./\\.\\./x`));
  assert.equal(existsSync(join(root, "x.json")), false);
  assert.deepEqual(errorsOf(compile(root, "-b", ".wms/types")), { [`${TAG}/calculation.js`]: wrongLines(calculation) });
});

test("a print form with a broken descriptor is told and left open, and one without code is not", (context) => {
  const root = project(context, {
    ...printing,
    [`${CARD}/form.json`]: "{",
    [`${CARD}/index.js`]: "nothing.is.judged;\n",
    [`${TAG}/form.json`]: formOf("LAYOUT", "library.readers"),
    [`${TAG}/calculation.js`]: undefined,
  });
  const { status, out } = types(root);
  assert.equal(status, 0);
  assert.match(out, new RegExp(`${CARD}/form\\.json:1 {2}\\S`));
  assert.doesNotMatch(out, /tag/);
  assert.equal(compile(root, "-b", ".wms/types"), "");
});
