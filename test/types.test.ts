import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";

const KIT = fileURLToPath(new URL("../../", import.meta.url));

/** What the compiler says about a folder of code in a project that has the kit installed. */
function compile(context: TestContext, name: string): string {
  const project = mkdtempSync(join(tmpdir(), "kit-types-"));
  context.after(() => rmSync(project, { recursive: true }));
  cpSync(join(KIT, "test/fixtures/types", name), project, { recursive: true });
  mkdirSync(join(project, "node_modules/@nus-wms"), { recursive: true });
  // A junction needs no privilege on Windows.
  symlinkSync(KIT, join(project, "node_modules/@nus-wms/automation-kit"), "junction");
  const tsc = join(KIT, "node_modules/typescript/bin/tsc");
  const { status, stdout, stderr } = spawnSync(process.execPath, [tsc, "-p", "jsconfig.json"], {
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
