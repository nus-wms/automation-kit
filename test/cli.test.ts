import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const FIXTURE = fileURLToPath(new URL("../../test/fixtures/project", import.meta.url));

function cli(args: string[], cwd = FIXTURE): { status: number | null; out: string; err: string } {
  const { status, stdout, stderr } = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8" });
  return { status, out: stdout, err: stderr };
}

test("a folder in order gives 0", () => {
  assert.deepEqual(cli(["check"]), { status: 0, out: "No problems found.\n", err: "" });
  assert.equal(cli(["check", FIXTURE], tmpdir()).status, 0);
});

test("problems are printed with their places and give 1", (context) => {
  const root = mkdtempSync(join(tmpdir(), "kit-cli-"));
  context.after(() => rmSync(root, { recursive: true }));
  writeFileSync(join(root, "wms-automation.json"), '{\n  "format": 1,\n  "name": "x"\n}');
  const { status, out } = cli(["check", root]);
  assert.equal(status, 1);
  assert.match(out, /^wms-automation\.json:3 {2}\S.*\n$/);
});

test("what was not checked is printed under its own heading and gives 0", (context) => {
  const root = mkdtempSync(join(tmpdir(), "kit-cli-"));
  context.after(() => rmSync(root, { recursive: true }));
  cpSync(FIXTURE, root, { recursive: true });
  rmSync(join(root, ".wms"), { recursive: true });
  const { status, out } = cli(["check", root]);
  assert.equal(status, 0);
  assert.match(out, /^No problems found\.\n\nNot checked:\n\.wms\/company\.json {2}\S.*\n$/);
  rmSync(join(root, "shared/rounded/snippet.json"));
  assert.equal(cli(["check", root]).status, 1);
});

test("a wrong command or a folder without a project gives 2", () => {
  for (const args of [[], ["chek"], ["check", "a", "b"], ["check", "--fix"], ["types", "a", "b"]]) {
    const { status, out, err } = cli(args);
    assert.deepEqual([status, out], [2, ""], args.join(" "));
    assert.match(err, /wms-automation check \[directory\]/);
    assert.match(err, /wms-automation types \[directory\]/);
  }
  for (const command of ["check", "types"]) {
    const { status, err } = cli([command, tmpdir()]);
    assert.equal(status, 2);
    assert.match(err, /wms-automation\.json/);
    assert.doesNotMatch(err, /\n\s+at /);
  }
});
