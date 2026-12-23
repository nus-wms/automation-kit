import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { readCompany } from "../src/company/description.js";
import { walk } from "../src/company/paths.js";

const CASES = new URL("../../path-cases/", import.meta.url);

interface Case {
  about: string;
  dataLanguages: string[];
  root: string;
  objects: object;
  paths: Record<string, string>;
}

const files = readdirSync(CASES).filter((name) => name.endsWith(".json"));

test("there are path cases", () => assert.notEqual(files.length, 0));

for (const name of files) {
  test(`path case ${name}`, () => {
    const text = readFileSync(new URL(name, CASES), "utf8");
    const { about, dataLanguages, root, objects, paths, ...rest } = JSON.parse(text) as Case;
    assert.deepEqual(rest, {});
    const description = { format: 1, dataLanguages, events: [], objects, connections: [], variables: [] };
    const file = readCompany(Buffer.from(JSON.stringify(description)));
    assert.ok("company" in file);
    for (const [path, expected] of Object.entries(paths)) {
      const verdict = walk(file.company, root, path.split("."));
      const found = "code" in verdict ? verdict.code : "unchecked" in verdict ? "unchecked" : "ok";
      assert.equal(found, expected, `${about}: ${path}`);
      if ("code" in verdict) assert.match(verdict.message, /^\S.+/);
    }
  });
}
