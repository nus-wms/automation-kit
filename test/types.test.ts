import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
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

for (const kind of ["subscription", "snippet", "form"]) {
  test(`the types of a company find what is wrong in the code of a ${kind}, and nothing else`, (context) => {
    const output = compileFolder(context, "test/fixtures/types/company", `${kind}.json`);
    const code = readFileSync(join(KIT, `test/fixtures/types/company/${kind}.js`), "utf8");
    assert.deepEqual(errorsOf(output), { [`${kind}.js`]: wrongLines(code) }, output);
  });
}

test("the settings the README gives a project without a description take code in order", (context) => {
  const blocks = readFileSync(join(KIT, "README.md"), "utf8").matchAll(/```json\n([\s\S]*?)```/g);
  const settings = [...blocks].map(([, text = ""]) => text).filter((text) => text.includes("checkJs"));
  assert.equal(settings.length, 1);
  const project = installed(context);
  writeFileSync(join(project, "jsconfig.json"), settings[0] ?? "");
  const code = 'const code = event.data.barcode;\nwms.log(code, event.get("data.barcode"), event.eventId);\n';
  writeFileSync(join(project, "a.js"), code);
  writeFileSync(join(project, "b.js"), `export default function () {\n${code}}\n`);
  writeFileSync(join(project, "c.js"), code);
  assert.equal(compile(project, "-p", "jsconfig.json"), "");
});
