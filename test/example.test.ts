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

test("the example project is in order, and the tables its description lacks are told", () => {
  const { problems, unchecked } = loadProject(EXAMPLE).review();
  assert.deepEqual(problems, []);
  assert.deepEqual(
    unchecked.map(({ file }) => file),
    ["print-forms/library.books/reader-card/form.json", "print-forms/library.books/shelf-tag/form.json"],
  );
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
  const code = readFileSync(join(project, ALARM), "utf8");
  writeFileSync(join(project, ALARM), code.replace("data.planned", "data.plannd"));
  assert.deepEqual(errorsOf(compile(project, "-b", "jsconfig.json")), { [ALARM]: [4] });
});
