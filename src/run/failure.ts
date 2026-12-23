import { isNativeError } from "node:util/types";
import type { Calls } from "./calls.js";
import { type Files, framesOf } from "./frames.js";
import type { Failure, Frame, ParameterFailure } from "./model.js";
import type { SyntaxProblem } from "./source.js";

export const NEVER_SETTLED = "The snippet ended while awaiting a promise that never settled";
export const CLOSED_BODY = "The snippet's code closes the function it runs in";

const MAX_TEXT = 2000;
const MAX_PREVIEW = 40;
const QUALIFIED_NAME = /\b(?:[a-z_][\w$]{0,64}\.){1,16}[A-Z][\w$]{0,128}(?:\.[\w$<>]{1,64}){0,8}:?\s?/g;
const SOURCE_FILE = /\(?[\w$/.\\-]{0,256}\.(?:java|kt|class)(?::\d{1,6})?\)?/g;

/** What the run learnt beside the error itself; it names the error as WMS does. */
export interface Evidence {
  /** The last call refused for its parameters. */
  parameter?: { message: string; failure: ParameterFailure } | undefined;
  /** The last shared snippet called while its code could not be read, and why. */
  unreadable?: { snippet: string; problem: SyntaxProblem } | undefined;
  /** The last connection call that got no answer. */
  failed?: { connection: string; message: string } | undefined;
}

export function scriptError(message: string, frames: Frame[] = []): Failure {
  return { kind: "SCRIPT_ERROR", message, frames };
}

/** What it takes to name an uncaught value. */
export interface Surroundings {
  files: Files;
  calls: Pick<Calls, "answered">;
  /** `SyntaxError.prototype` of the run's own realm. */
  syntaxError: object;
}

/** The failure an uncaught value of the code is. Reads the value, so it belongs inside the run's time limit. */
export function thrownFailure(thrown: unknown, { files, calls, syntaxError }: Surroundings): Failure {
  if (!isNativeError(thrown)) return scriptError(`Uncaught ${described(thrown)}`);
  const name = read(thrown, "name") ?? "Error";
  const message = read(thrown, "message") ?? "";
  const text = name === "" ? message : message === "" ? name : `${name}: ${message}`;
  const failure = scriptError(text, framesOf(read(thrown, "stack") ?? "", message, files));
  if (Object.prototype.isPrototypeOf.call(syntaxError, thrown)) {
    // To WMS every SyntaxError is one of the code itself, a text JSON.parse could not read included.
    return { ...withLine(failure), kind: "SYNTAX_ERROR", frames: [] };
  }
  const connection = read(thrown, "connection");
  const httpStatus = Number(read(thrown, "status", "number"));
  if (name !== "HttpError" || connection === undefined || !calls.answered(connection, httpStatus)) return failure;
  return { ...failure, message: read(thrown, "statusText") ?? "", connection, httpStatus };
}

export function syntaxFailure(problem: SyntaxProblem): Failure {
  return {
    kind: "SYNTAX_ERROR",
    message: problem.message,
    frames: problem.line === undefined ? [] : [{ line: problem.line }],
  };
}

/** An uncaught error is named by the evidence only while it still carries the evidence's words. */
export function named(failure: Failure, { parameter, unreadable, failed }: Evidence): Failure {
  if (failure.kind !== "SCRIPT_ERROR") return failure;
  if (unreadable && failure.message.includes(`${unreadable.snippet} could not be read`)) {
    const { snippet, problem } = unreadable;
    const place = problem.line === undefined ? { snippet } : { snippet, line: problem.line };
    return { ...failure, kind: "SYNTAX_ERROR", message: problem.message, frames: [place, ...failure.frames] };
  }
  if (parameter && failure.message.includes(parameter.message)) {
    return { ...failure, kind: "PARAMETER", message: parameter.message, parameter: parameter.failure };
  }
  if (failed && failure.message.includes(failed.message)) return { connection: failed.connection, ...failure };
  return failure;
}

/** The failure as WMS returns it: with the line of the entry's code, the file of the innermost place and shorter texts. */
export function returned(failure: Failure, files: Files): Failure {
  const inner = failure.frames[0];
  const file = inner && [...files].find(([, { snippet }]) => snippet === inner.snippet)?.[0];
  const { target, parameter } = failure;
  const preview = parameter?.preview?.slice(0, MAX_PREVIEW);
  return {
    ...withLine(failure),
    message: withoutHostNames(failure.message),
    ...(file !== undefined && { file }),
    ...(target !== undefined && { target: target.slice(0, MAX_TEXT) }),
    ...(parameter && { parameter: { ...parameter, ...(preview !== undefined && { preview }) } }),
  };
}

function withLine(failure: Failure): Failure {
  const line = failure.frames.find((frame) => frame.snippet === undefined)?.line;
  return { ...failure, ...(line !== undefined && { line }) };
}

/** WMS cuts a text and leaves out what looks like its own classes and source files. */
function withoutHostNames(text: string): string {
  return text.slice(0, MAX_TEXT).replace(QUALIFIED_NAME, "").replace(SOURCE_FILE, "").trim();
}

function read(thrown: object, key: string, type: "string" | "number" = "string"): string | undefined {
  try {
    const value = (thrown as Record<string, unknown>)[key];
    return typeof value === type ? String(value) : undefined;
  } catch {
    return undefined;
  }
}

function described(value: unknown): string {
  try {
    return typeof value === "object" && value !== null ? (JSON.stringify(value) ?? String(value)) : String(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}
