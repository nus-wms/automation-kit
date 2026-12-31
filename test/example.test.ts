import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Ajv } from "ajv";
import { loadProject } from "../src/index.js";
import { compile, errorsOf, installed, KIT } from "./compile.js";

const CLI = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const EXAMPLE = join(KIT, "examples/project");
const ALARM = "subscriptions/pdt.discrepancy/discrepancy-alarm/index.js";
const CARD = "print-forms/library.books/reader-card/index.js";
const TAG = "print-forms/library.books/shelf-tag/calculation.js";

function misspell(project: string, file: string, right: string, wrong: string): void {
  const code = readFileSync(join(project, file), "utf8");
  assert.ok(code.includes(right));
  writeFileSync(join(project, file), code.replace(right, wrong));
}

test("the example project is in order, and all of it is checked", () => {
  assert.deepEqual(loadProject(EXAMPLE).review(), { problems: [], unchecked: [] });
});

test("a misspelt field of a print form is told with its file and line", (context) => {
  const project = installed(context, "examples/project");
  misspell(project, CARD, '"readerId.name"', '"readerId.nam"');
  misspell(project, TAG, "shelfMark:", "shelfMrak:");
  const { status, stdout } = spawnSync(process.execPath, [CLI, "check", project], { encoding: "utf8" });
  assert.equal(status, 1);
  assert.match(stdout, new RegExp(`^${CARD}:2 {2}.*"loans".*"readerId" has no field "nam"`, "m"));
  assert.match(stdout, new RegExp(`^${TAG}:3 {2}.*"shelfMrak".*shelfMark`, "m"));
});

test("the tests of the example pass", (context) => {
  const project = installed(context, "examples/project");
  // A run inside a run of the tests would report to it.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const { status, stdout } = spawnSync(process.execPath, ["--test"], { cwd: project, encoding: "utf8", env });
  assert.equal(status, 0, stdout);
  for (const name of ["the card lists who took the book", "the mark has the shelf and the author"]) {
    assert.ok(stdout.includes(name), stdout);
  }
});

test("the description of the example is one WMS could write", () => {
  const read = (file: string) => JSON.parse(readFileSync(join(EXAMPLE, ".wms", file), "utf8")) as object;
  const ajv = new Ajv({ allErrors: true, strict: false });
  ajv.validate(read("schemas/company.schema.json"), read("company.json"));
  assert.deepEqual(ajv.errors, null);
});

test("the editor finds nothing in the example, and a misspelt path once there is one", (context) => {
  const project = installed(context, "examples/project");
  const { stdout } = spawnSync(process.execPath, [CLI, "types", project], { encoding: "utf8" });
  assert.equal(stdout, "The types are in .wms/types.\n");
  assert.equal(compile(project, "-b", "jsconfig.json"), "");
  misspell(project, ALARM, "data.planned", "data.plannd");
  misspell(project, CARD, '"readerId.name"', '"readerId.nam"');
  assert.deepEqual(errorsOf(compile(project, "-b", "jsconfig.json")), { [ALARM]: [4], [CARD]: [2] });
});
