import { sep } from "node:path";
import type { Failure, Frame, LogLine, Outcome, ParameterFailure, SentRequest } from "./run/model.js";

/** An error the code did not catch, as WMS would report it, with what the run did until then. */
export class SnippetError extends Error implements Failure {
  override name = "SnippetError";
  /** What WMS shows; `message` adds the place to it. */
  readonly reason: string;
  readonly kind: Failure["kind"];
  /** The line of the subscription's code. */
  declare readonly line?: number;
  /** From the innermost place outwards. */
  readonly frames: Frame[];
  /** The file of the innermost place, from the root of the project. */
  readonly file: string;
  declare readonly connection?: string;
  declare readonly httpStatus?: number;
  declare readonly limit?: "CPU";
  declare readonly refusal?: "FULL_URL" | "OUTSIDE_ADDRESS";
  declare readonly target?: string;
  declare readonly parameter?: ParameterFailure;
  readonly requests: SentRequest[];
  readonly logs: LogLine[];

  constructor(failure: Failure, { requests, logs }: Outcome, places: Places) {
    const { message, kind, frames, file: _, ...details } = failure;
    const file = places.fileOf(frames[0]);
    super(`${message}\n  at ${withLine(file, frames[0] ?? failure)}`);
    this.reason = message;
    this.kind = kind;
    this.frames = frames;
    this.file = file;
    this.requests = requests;
    this.logs = logs;
    Object.assign(this, details);
    // The kit's own frames tell the author nothing; these open in an editor.
    const absolute = (frame?: Frame) =>
      withLine(`${places.root}${sep}${places.fileOf(frame).replaceAll("/", sep)}`, frame);
    const stack = (frames.length === 0 ? [{ ...(failure.line !== undefined && { line: failure.line }) }] : frames).map(
      (frame) => `    at ${absolute(frame)}`,
    );
    const caller = (this.stack ?? "").slice(`${this.name}: ${this.message}`.length).split("\n");
    this.stack = [`${this.name}: ${message}`, ...stack, ...caller.filter((line) => !line.includes(KIT) && line)].join(
      "\n",
    );
  }
}

const KIT = new URL(".", import.meta.url).href;

/** Where the code of a run lies. */
export interface Places {
  root: string;
  /** The file of a place, from the root with forward slashes; the entry's when there is no place. */
  fileOf(frame: Frame | undefined): string;
}

function withLine(file: string, frame: Frame | undefined): string {
  return frame?.line === undefined ? file : `${file}:${frame.line}`;
}
