import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";

const KIT = fileURLToPath(new URL("../../", import.meta.url));

/** The lines the compiler finds something on, in `file`. */
const linesOf = (output: string, file: string): number[] => [
  ...new Set(
    [...output.matchAll(/^([^\n(]+)\((\d+),\d+\): error/gm)]
      .filter(([, at]) => at === file)
      .map(([, , line]) => Number(line)),
  ),
];

const compile = (context: TestContext, name: string) => compileFolder(context, `test/fixtures/types/${name}`);

/** What the compiler says about a folder of code in a project that has the kit installed. */
function compileFolder(context: TestContext, folder: string, config = "jsconfig.json"): string {
  const project = mkdtempSync(join(tmpdir(), "kit-types-"));
  context.after(() => rmSync(project, { recursive: true }));
  cpSync(join(KIT, folder), project, { recursive: true });
  mkdirSync(join(project, "node_modules/@nus-wms"), { recursive: true });
  // A junction needs no privilege on Windows.
  symlinkSync(KIT, join(project, "node_modules/@nus-wms/automation-kit"), "junction");
  // npm puts the library beside the kit, which depends on it.
  symlinkSync(join(KIT, "node_modules/decimal.js"), join(project, "node_modules/decimal.js"), "junction");
  const tsc = join(KIT, "node_modules/typescript/bin/tsc");
  const { status, stdout, stderr } = spawnSync(process.execPath, [tsc, "-p", config], {
    cwd: project,
    encoding: "utf8",
  });
  assert.equal(stderr, "");
  assert.equal(status === 0, stdout === "", stdout);
  return stdout;
}

test("everything the code finds in WMS is declared", (context) => assert.equal(compile(context, "valid"), ""));

test("a misspelt name of the API is an error", (context) => {
  assert.match(compile(context, "misspelt"), /index\.js.*'conections'/);
});

test("a return in the exported function is no error, one outside a function is", (context) => {
  assert.equal(compile(context, "exported"), "");
  assert.match(compile(context, "returning"), /index\.js.*TS1108/);
});

for (const kind of ["subscription", "snippet"]) {
  test(`the types of a company find what is wrong in the code of a ${kind}, and nothing else`, (context) => {
    const output = compileFolder(context, "test/fixtures/types/company", `${kind}.json`);
    const code = readFileSync(join(KIT, `test/fixtures/types/company/${kind}.js`), "utf8").split("\n");
    const wrong = code.flatMap((line, index) => (line.endsWith("// error") ? [index + 1] : []));
    assert.deepEqual(linesOf(output, `${kind}.js`), wrong, output);
    assert.equal(output.match(/^\S+\(/gm)?.length, output.match(new RegExp(`^${kind}\\.js\\(`, "gm"))?.length, output);
  });
}

test("the types of the example project hold", (context) =>
  assert.equal(compileFolder(context, "examples/project"), ""));
