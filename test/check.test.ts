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

type Content = string | { base64: string } | { text: string; times: number };
interface Case {
  about: string;
  files: Record<string, Content>;
  problems: { code: string; file: string; key?: string }[];
}

function bytes(content: Content): Uint8Array {
  if (typeof content === "string") return Buffer.from(content);
  if ("base64" in content) return Buffer.from(content.base64, "base64");
  return Buffer.from(content.text.repeat(content.times));
}

/** What the two sides compare; the order of the problems of one file is nobody's promise. */
const compared = (problems: Case["problems"]) =>
  problems.map(({ file, code, key }) => [file, code, key ?? ""].join(" ")).sort();

const names = readdirSync(CASES).filter((file) => file.endsWith(".json"));

test("there are cases", () => assert.ok(names.length > 0));

for (const name of names) {
  test(`structure ${name}`, () => {
    const { about, files, problems, ...unknown } = JSON.parse(readFileSync(new URL(name, CASES), "utf8")) as Case;
    assert.deepEqual(unknown, {});
    const found = checkFiles(new Map(Object.entries(files).map(([path, content]) => [path, bytes(content)])));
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

test("at most a thousand problems are reported", () => {
  const params = Array.from({ length: 5000 }, () => "{}").join();
  const text = `{ "name": "A", "params": [${params}] }`;
  assert.equal(check(["shared/a/snippet.json", text], ["shared/a/index.js", ""]).length, 1000);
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
    });
    symlinkSync("../code", join(root, "shared/linked"));
    symlinkSync("../a/index.js", join(root, "shared/b/index.js"));
    symlinkSync("../../notes.md", join(root, "shared/a/README.md"));
    symlinkSync("../notes.md", join(root, "shared/README.md"));
    assert.deepEqual(
      loadProject(root)
        .check()
        .map(({ file, code }) => [file, code]),
      [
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
