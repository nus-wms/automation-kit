import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { compile, errorsOf, installed, KIT, wrongLines } from "./compile.js";

/** What the compiler says about a folder of code in a project that has the kit installed. */
const compileFolder = (context: TestContext, folder: string, config = "jsconfig.json"): string =>
  compile(installed(context, folder), "-p", config);

const compileFixture = (context: TestContext, name: string) => compileFolder(context, `test/fixtures/types/${name}`);

test("everything the code finds in WMS is declared", (context) => assert.equal(compileFixture(context, "valid"), ""));

test("a misspelt name of the API is an error", (context) => {
  assert.match(compileFixture(context, "misspelt"), /index\.js.*'conections'/);
});

test("a return in the exported function is no error, one outside a function is", (context) => {
  assert.equal(compileFixture(context, "exported"), "");
  assert.match(compileFixture(context, "returning"), /index\.js.*TS1108/);
});

for (const kind of ["subscription", "snippet"]) {
  test(`the types of a company find what is wrong in the code of a ${kind}, and nothing else`, (context) => {
    const output = compileFolder(context, "test/fixtures/types/company", `${kind}.json`);
    const code = readFileSync(join(KIT, `test/fixtures/types/company/${kind}.js`), "utf8");
    assert.deepEqual(errorsOf(output), { [`${kind}.js`]: wrongLines(code) }, output);
  });
}

test("the types of the example project hold", (context) =>
  assert.equal(compileFolder(context, "examples/project"), ""));
