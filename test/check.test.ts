import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkFiles, type Problem } from "../src/check/check.js";
import { loadProject } from "../src/index.js";

const CASES = new URL("../../structure-cases/", import.meta.url);
const FIXTURE = fileURLToPath(new URL("../../test/fixtures/project", import.meta.url));

type Content = string | { base64: string; bytes?: number } | { text: string; times: number };
interface Case {
  about: string;
  files: Record<string, Content>;
  links?: string[];
  problems: { code: string; file: string; key?: string }[];
}

function bytes(content: Content): Uint8Array {
  if (typeof content === "string") return Buffer.from(content);
  if ("base64" in content) {
    const own = Buffer.from(content.base64, "base64");
    return Buffer.concat([own], content.bytes ?? own.length);
  }
  return Buffer.from(content.text.repeat(content.times));
}

/** What the two sides compare; the order of the problems of one file is nobody's promise. */
const compared = (problems: Case["problems"]) =>
  problems.map(({ file, code, key }) => [file, code, key ?? ""].join(" ")).sort();

const casesIn = (folder: string): string[] =>
  readdirSync(new URL(folder, CASES))
    .filter((file) => file.endsWith(".json"))
    .map((file) => folder + file);
const names = [...casesIn("./"), ...casesIn("./print-forms/")];

test("there are cases of both parts of a project", () => {
  assert.ok(casesIn("./").length > 0);
  assert.ok(casesIn("./print-forms/").length > 0);
});

for (const name of names) {
  test(`structure ${name}`, () => {
    const { about, files, links, problems, ...unknown } = JSON.parse(
      readFileSync(new URL(name, CASES), "utf8"),
    ) as Case;
    assert.deepEqual(unknown, {});
    const found = checkFiles(new Map(Object.entries(files).map(([path, content]) => [path, bytes(content)])), links);
    assert.deepEqual(compared(found), compared(problems), about);
    assert.deepEqual(
      found.map(({ file }) => file),
      found.map(({ file }) => file).sort(),
    );
    for (const { message } of found) assert.match(message, /\S/);
  });
}

const marker: [string, string] = ["wms-config.json", '{ "format": 2 }'];
const check = (...files: [string, string][]): Problem[] =>
  checkFiles(new Map([marker, ...files].map(([path, text]) => [path, Buffer.from(text)])));

test("a problem inside a descriptor names its line", () => {
  const snippet = `{
  "nmae": "A",
  "params": [
    { "name": "a", "type": "DATE", "required": true },
    {
      "name": "b",
      "type": "Date", "required": true
    },
    { "name": "c" },
    5
  ]
}`;
  const found = check(["shared/a/snippet.json", snippet], ["shared/a/index.js", ""]);
  assert.deepEqual(Object.fromEntries(found.map(({ key, line }) => [key, line])), {
    nmae: 2,
    name: 1,
    "params[1].type": 7,
    "params[2].type": 9,
    "params[2].required": 9,
    "params[3]": 10,
  });
  const line = (text: string) => check(["shared/a/snippet.json", text], ["shared/a/index.js", ""])[0]?.line;
  assert.equal(line('{\n  "name": "A",\n  "params" []\n}'), 3);
  assert.equal(line('{\n  "name": "A",\n'), 3);
  assert.equal(line('{\n  "name": "A",\n  "name": "B"\n}'), 3);
});

test("a problem says what to do about it", () => {
  const messages = (...files: [string, string][]) => check(...files).map(({ message }) => message);
  const [mismatch] = messages(
    ["subscriptions/a/b/subscription.json", '{ "name": "A", "event": "catalog.barcode.created" }'],
    ["subscriptions/a/b/index.js", ""],
  );
  assert.match(mismatch ?? "", /subscriptions\/catalog\.barcode/);
  const [type] = messages(
    ["shared/a/snippet.json", '{ "name": "A", "params": [{ "name": "a", "type": "Date", "required": true }] }'],
    ["shared/a/index.js", ""],
  );
  assert.match(type ?? "", /STRING, NUMBER, BOOLEAN, DATE, OBJECT, ARRAY/);
  const [key] = messages(["shared/a/snippet.json", '{ "nmae": "A", "name": "A" }'], ["shared/a/index.js", ""]);
  assert.match(key ?? "", /name, description, params/);
  const version = (file: string, text: string) => checkFiles(new Map([[file, Buffer.from(text)]]))[0]?.message ?? "";
  assert.match(version("wms-config.json", '{ "format": 3 }'), /update @nus-wms\/automation-kit/);
  assert.match(version("wms-config.json", '{ "format": 2.0 }'), /write it as 2$/);
  for (const advice of [
    version("wms-config.json", '{ "format": 1 }'),
    version("wms-automation.json", '{ "format": 1 }'),
  ]) {
    assert.match(advice, /export the project from WMS again/);
    assert.match(advice, /1\.x/);
  }
});

const FORM = "print-forms/library.books/tag";
const formWith = (layout: string, ...more: [string, string][]): Problem[] =>
  check(
    [`${FORM}/form.json`, '{ "kind": "LAYOUT", "name": "Tag", "table": "library.books" }'],
    [`${FORM}/layout.json`, layout],
    ...more,
  );

test("a layout that is no JSON names its line, and one WMS alone can judge is left to it", () => {
  assert.deepEqual(
    formWith('{\n  "format" 1\n}').map(({ code, line }) => [code, line]),
    [["InvalidJson", 2]],
  );
  const odd = [
    "{}",
    '{ "bands": null }',
    '{ "bands": [null, 1, "image", [{ "kind": "image" }]] }',
    '{ "kind": "image" }',
  ];
  for (const layout of odd) assert.deepEqual(formWith(layout), [], layout);
  const deep = '{ "a": '.repeat(5000) + '{ "kind": "image", "id": "deep", "image": "a.png" }' + "}".repeat(5000);
  assert.deepEqual(
    formWith(deep).map(({ code }) => code),
    ["PictureMissing"],
  );
});

test("a problem of a print form says what to do about it", () => {
  const image = (name: string) => `{ "elements": [{ "kind": "image", "id": "logo", "image": "${name}" }] }`;
  const [missing] = formWith(image("a.png"));
  assert.match(missing?.message ?? "", /"logo" shows "a\.png".*print-forms\/images/);
  const large = formWith(image("a.png"), ["print-forms/images/a.png", "x".repeat(1_048_577)]);
  assert.match(large[0]?.message ?? "", /1048577 bytes.*PNG.*1048576/);
  const [unexpected] = formWith("{}", [`${FORM}/index.js`, ""]);
  assert.match(unexpected?.message ?? "", /LAYOUT has form\.json, layout\.json/);
  const [mismatch] = check([`${FORM}/form.json`, '{ "kind": "NONE", "name": "Tag", "table": "library.shelves" }']);
  assert.match(mismatch?.message ?? "", /print-forms\/library\.shelves\/tag/);
});

test("at most a thousand problems are reported", () => {
  const params = Array.from({ length: 5000 }, () => "{}").join();
  const text = `{ "name": "A", "params": [${params}] }`;
  assert.equal(check(["shared/a/snippet.json", text], ["shared/a/index.js", ""]).length, 1000);
});

test("many problems of the automations leave room for those of the print forms, which come first", () => {
  const snippets = Array.from({ length: 300 }, (_, i): [string, string] => [
    `shared/s${i}/snippet.json`,
    '{ "a": 1, "b": 2, "c": 3 }',
  ]);
  const found = check(...snippets, [`${FORM}/form.json`, "{"]);
  assert.equal(found.length, 1000);
  assert.deepEqual([found[0]?.file, found[0]?.code], [`${FORM}/form.json`, "InvalidJson"]);
});

test("a name of characters nobody sees is blank in every descriptor", () => {
  const problems = [
    ...check(["shared/a/snippet.json", '{ "name": "\u200b" }'], ["shared/a/index.js", ""]),
    ...check(
      ["subscriptions/a.b/c/subscription.json", '{ "name": "\u200b", "event": "a.b.created" }'],
      ["subscriptions/a.b/c/index.js", ""],
    ),
  ];
  assert.deepEqual(
    problems.map(({ code, key }) => [code, key]),
    [
      ["InvalidValue", "name"],
      ["InvalidValue", "name"],
    ],
  );
});

test("a file of the folder of pictures that would stop the read is told, used or not", (context) => {
  const images = "print-forms/images";
  const root = folder(context, { [`${images}/source.psd`]: "x", [`${images}/notes.md`]: "x" });
  writeFileSync(join(root, images, "source.psd"), Buffer.alloc(4_194_305));
  writeFileSync(join(root, images, "poster.png"), Buffer.alloc(4_194_305));
  writeFileSync(join(root, images, "largest.psd"), Buffer.alloc(4_194_304));
  assert.deepEqual(
    loadProject(root)
      .check()
      .map(({ file, code }) => [file, code]),
    [
      [`${images}/poster.png`, "FileTooLarge"],
      [`${images}/source.psd`, "FileTooLarge"],
    ],
  );
});

test("a link named node_modules is a link, and a folder of that name is not looked into", (context) => {
  const root = folder(context, { "notes.md": "", "shared/node_modules/a/snippet.json": "{" });
  mkdirSync(join(root, "subscriptions"));
  symlinkSync("../notes.md", join(root, "subscriptions/node_modules"));
  assert.deepEqual(
    loadProject(root)
      .check()
      .map(({ file, code }) => [file, code]),
    [["subscriptions/node_modules", "SymbolicLink"]],
  );
});

/** A folder on disk with `files`. */
function folder(context: TestContext, files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "kit-check-"));
  context.after(() => rmSync(root, { recursive: true }));
  for (const [path, text] of Object.entries({ [marker[0]]: marker[1], ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

test("the example has the schemas of the format", () => {
  const schemas = new URL("../../schemas/", import.meta.url);
  const copies = new URL("../../examples/project/.wms/schemas/", import.meta.url);
  // The kit reads the description by its own code, so it ships no schema of it.
  assert.deepEqual(readdirSync(copies), ["company.schema.json", ...readdirSync(schemas)]);
  for (const file of readdirSync(schemas)) {
    assert.equal(readFileSync(new URL(file, copies), "utf8"), readFileSync(new URL(file, schemas), "utf8"), file);
  }
});

test("a project checks its own folder", (context) => {
  assert.deepEqual(loadProject(FIXTURE).check(), []);
  const root = folder(context, {
    "shared/a/snippet.json": '{ "nmae": "A", "name": "A" }',
    "shared/a/index.js": "",
    "shared/a/node_modules/x/snippet.json": "{}",
    "shared/node_modules/x/y/snippet.json": "{}",
    "Shared.txt": "",
    "node_modules/shared/b/snippet.json": "{}",
  });
  assert.deepEqual(
    loadProject(root)
      .check()
      .map(({ file, code, key, line }) => [file, code, key, line]),
    [["shared/a/snippet.json", "UnknownKey", "nmae", 1]],
  );
});

test("a project checks the print forms of its own folder", (context) => {
  const form = '{ "kind": "LAYOUT", "name": "Tag", "table": "library.books" }';
  const layout = (name: string) => `{ "elements": [{ "kind": "image", "id": "logo", "image": "${name}" }] }`;
  const root = folder(context, {
    [`${FORM}/form.json`]: form,
    [`${FORM}/layout.json`]: layout("logo.png"),
    [`${FORM}/node_modules/x/form.json`]: "{}",
    "print-forms/library.books/card/form.json": form,
    "print-forms/library.books/card/layout.json": layout("drawing.svg"),
    "print-forms/library.books/card/Calculation.js": "",
    "print-forms/images/logo.png": "x",
    "print-forms/images/drawing.svg": "x",
    "print-forms/images/Stamp.png": "x",
    "print-forms/README.md": "",
  });
  assert.deepEqual(
    loadProject(root)
      .check()
      .map(({ file, code }) => [file, code]),
    [
      ["print-forms/images/Stamp.png", "InvalidPictureName"],
      ["print-forms/images/drawing.svg", "InvalidPictureName"],
      ["print-forms/library.books/card/Calculation.js", "UnexpectedFile"],
    ],
  );
});

test(
  "a symbolic link where a file of the format would be is a problem",
  { skip: process.platform === "win32" && "creating a link needs a privilege there" },
  (context) => {
    const root = folder(context, {
      "code/index.js": "",
      "code/snippet.json": '{ "name": "A" }',
      "shared/a/snippet.json": '{ "name": "A" }',
      "shared/a/index.js": "",
      "shared/b/snippet.json": '{ "name": "B" }',
      "notes.md": "",
      "logo.png": "",
      "form/form.json": "{",
      "print-forms/library.books/tag/form.json": '{ "kind": "LAYOUT", "name": "Tag", "table": "library.books" }',
      "print-forms/library.books/tag/README.md": "",
      "print-forms/images/README.md": "",
    });
    symlinkSync("../code", join(root, "shared/linked"));
    symlinkSync("../a/index.js", join(root, "shared/b/index.js"));
    symlinkSync("../../notes.md", join(root, "shared/a/README.md"));
    symlinkSync("../notes.md", join(root, "shared/README.md"));
    symlinkSync("../../../notes.md", join(root, "print-forms/library.books/tag/layout.json"));
    symlinkSync("../../../notes.md", join(root, "print-forms/library.books/tag/notes.md"));
    symlinkSync("../../form", join(root, "print-forms/library.books/linked"));
    symlinkSync("../../logo.png", join(root, "print-forms/images/logo.png"));
    symlinkSync("../../notes.md", join(root, "print-forms/images/notes.md"));
    symlinkSync("../notes.md", join(root, "print-forms/README.md"));
    assert.deepEqual(
      loadProject(root)
        .check()
        .map(({ file, code }) => [file, code]),
      [
        ["print-forms/README.md", "SymbolicLink"],
        ["print-forms/images/logo.png", "SymbolicLink"],
        ["print-forms/library.books/linked", "SymbolicLink"],
        ["print-forms/library.books/tag/layout.json", "SymbolicLink"],
        ["shared/README.md", "SymbolicLink"],
        ["shared/b/index.js", "SymbolicLink"],
        ["shared/linked", "SymbolicLink"],
      ],
    );
  },
);

test("a run names the problem of a descriptor it needs", (context) => {
  const root = folder(context, {
    "shared/a/snippet.json": '{\n  "name": "A",\n  "params": [{ "name": "a", "type": "Date", "required": true }]\n}',
    "shared/a/index.js": "",
  });
  assert.throws(() => loadProject(root).snippet("a"), {
    name: "KitError",
    message: /^shared\/a\/snippet\.json:3 .*STRING/,
  });
});
