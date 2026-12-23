#!/usr/bin/env node
import { placeOf } from "./check/problem.js";
import { KitError, loadProject } from "./index.js";

const USAGE = `Usage: wms-automation check [directory]

Checks that WMS can take the folder with the code of automations: the one with
wms-automation.json, from the given directory up. Names of the company and field paths
are checked by .wms/company.json. Exits with 1 when it finds problems.`;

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
    const { problems, unchecked } = loadProject(directory).review();
    for (const problem of problems) console.log(`${placeOf(problem)}  ${problem.message}`);
    if (problems.length === 0) console.log("No problems found.");
    if (unchecked.length > 0) console.log("\nNot checked:");
    for (const one of unchecked) console.log(`${placeOf(one)}  ${one.what}: ${one.reason}`);
    return problems.length === 0 ? 0 : 1;
  } catch (error) {
    if (!(error instanceof KitError)) throw error;
    console.error(error.message);
    return 2;
  }
}

process.exitCode = main(process.argv.slice(2));
