import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

export const KIT = fileURLToPath(new URL("../../", import.meta.url));

/** A folder with the kit installed, and with a copy of `folder` of the kit. */
export function installed(context: TestContext, folder?: string): string {
  const project = mkdtempSync(join(tmpdir(), "kit-types-"));
  context.after(() => rmSync(project, { recursive: true }));
  // What a run of the example leaves in its folder stays there.
  const isSource = (path: string): boolean => !/[\\/](node_modules|\.wms[\\/]types)$/.test(path);
  if (folder !== undefined) cpSync(join(KIT, folder), project, { recursive: true, filter: isSource });
  mkdirSync(join(project, "node_modules/@nus-wms"), { recursive: true });
  // A junction needs no privilege on Windows.
  symlinkSync(KIT, join(project, "node_modules/@nus-wms/automation-kit"), "junction");
  // npm puts the library beside the kit, which depends on it.
  symlinkSync(join(KIT, "node_modules/decimal.js"), join(project, "node_modules/decimal.js"), "junction");
  return project;
}

/** What the compiler says in the folder; nothing when all is right. */
export function compile(project: string, ...args: string[]): string {
  const tsc = join(KIT, "node_modules/typescript/bin/tsc");
  const { status, stdout, stderr } = spawnSync(process.execPath, [tsc, ...args], { cwd: project, encoding: "utf8" });
  assert.equal(stderr, "");
  assert.equal(status === 0, stdout === "", stdout);
  return stdout;
}

/** The lines the compiler finds something on, by the file. */
export function errorsOf(output: string): Record<string, number[]> {
  const found: Record<string, number[]> = {};
  for (const [, file = "", line] of output.matchAll(/^([^\n(]+)\((\d+),\d+\): error/gm)) {
    const lines = (found[file] ??= []);
    if (!lines.includes(Number(line))) lines.push(Number(line));
  }
  return found;
}

/** The lines of the code that end with `// error`. */
export const wrongLines = (code: string): number[] =>
  code.split("\n").flatMap((line, index) => (line.endsWith("// error") ? [index + 1] : []));
