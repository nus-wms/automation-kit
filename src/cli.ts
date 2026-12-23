#!/usr/bin/env node
import { placeOf } from "./check/problem.js";
import { KitError, loadProject } from "./index.js";

const USAGE = `Usage: wms-automation check [directory]

Checks that WMS can read the folder with the code of automations: the one with
wms-automation.json, from the given directory up. Exits with 1 when it finds problems.`;

function main(args: string[]): number {
  const [command, directory, ...rest] = args;
  if (command === "--help" || command === "-h") {
    console.log(USAGE);
    return 0;
  }
  if (command !== "check" || directory?.startsWith("-") || rest.length > 0) {
    console.error(USAGE);
    return 2;
  }
  try {
    const problems = loadProject(directory).check();
    for (const problem of problems) console.log(`${placeOf(problem)}  ${problem.message}`);
    if (problems.length === 0) console.log("No problems found.");
    return problems.length === 0 ? 0 : 1;
  } catch (error) {
    if (!(error instanceof KitError)) throw error;
    console.error(error.message);
    return 2;
  }
}

process.exitCode = main(process.argv.slice(2));
