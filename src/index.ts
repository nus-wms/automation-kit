import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
  version: string;
};

/** The kit's own version. */
export const VERSION: string = manifest.version;

export type { Review, Unchecked } from "./check/code.js";
export type { Problem } from "./check/problem.js";
export { KitError } from "./errors.js";
export * from "./project.js";
export { unreachable } from "./run/calls.js";
export type {
  Answer,
  Failure,
  FieldValues,
  Frame,
  LogLine,
  ParameterFailure,
  PrintRef,
  PrintRow,
  Reply,
  SentRequest,
  Stub,
  Unreachable,
} from "./run/model.js";
export { SnippetError } from "./snippet-error.js";
