#!/usr/bin/env node
import { placeOf } from "./check/problem.js";
import { KitError, loadProject } from "./index.js";
import { generateTypes, TYPES } from "./types/write.js";

const USAGE = `Usage: wms-automation check [directory]
       wms-automation types [directory]

Both work on the project the directory lies in: the nearest folder with
wms-automation.json, from the given directory up.

check  Checks that WMS can take the code. Names of the company and field paths are
       checked by .wms/company.json. Exits with 1 when it finds problems.
types  Writes the types of the company into .wms/types for the editor.`;

const COMMANDS: Record<string, (directory?: string) => number> = { check, types };

function check(directory?: string): number {
  const { problems, unchecked } = loadProject(directory).review();
  for (const problem of problems) console.log(`${placeOf(problem)}  ${problem.message}`);
  if (problems.length === 0) console.log("No problems found.");
  if (unchecked.length > 0) console.log("\nNot checked:");
  for (const one of unchecked) console.log(`${placeOf(one)}  ${one.what}: ${one.reason}`);
  return problems.length === 0 ? 0 : 1;
}

/** What is left open does not fail the command: it runs in `npm install`, and the check tells the same. */
function types(directory?: string): number {
  const left = generateTypes(loadProject(directory).root);
  console.log(`The types are in ${TYPES}.`);
  if (left.length > 0) console.log("\nLeft open:");
  for (const one of left) console.log(`${placeOf(one)}  ${one.message}`);
  return 0;
}

function main(args: string[]): number {
  const [name = "", directory, ...rest] = args;
  if (name === "--help" || name === "-h") {
    console.log(USAGE);
    return 0;
  }
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command || directory?.startsWith("-") || rest.length > 0) {
    console.error(USAGE);
    return 2;
  }
  try {
    return command(directory);
  } catch (error) {
    if (!(error instanceof KitError)) throw error;
    console.error(error.message);
    return 2;
  }
}

process.exitCode = main(process.argv.slice(2));
