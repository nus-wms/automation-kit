import { isNativeError } from "node:util/types";
import type { Calls } from "./calls.js";
import { type Files, framesOf } from "./frames.js";
import type { Failure, Frame, ParameterFailure } from "./model.js";
import type { SyntaxProblem } from "./source.js";

export const NEVER_SETTLED = "The snippet ended while awaiting a promise that never settled";
export const CLOSED_BODY = "The snippet's code closes the function it runs in";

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

/** The failure an uncaught value of the code is. Reads the value, so it belongs inside the run's time limit. */
export function thrownFailure(thrown: unknown, files: Files, calls: Pick<Calls, "answered">): Failure {
  if (!isNativeError(thrown)) return scriptError(`Uncaught ${described(thrown)}`);
  const name = read(thrown, "name") ?? "Error";
  const message = read(thrown, "message") ?? "";
  const text = name === "" ? message : message === "" ? name : `${name}: ${message}`;
  const failure = scriptError(text, framesOf(read(thrown, "stack") ?? "", message, files));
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

/** Adds the line of the entry's code and the file of the innermost place. */
export function placed(failure: Failure, files: Files): Failure {
  const line = failure.frames.find((frame) => frame.snippet === undefined)?.line;
  const inner = failure.frames[0];
  const file = inner && [...files].find(([, { snippet }]) => snippet === inner.snippet)?.[0];
  return { ...failure, ...(line !== undefined && { line }), ...(file !== undefined && { file }) };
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
