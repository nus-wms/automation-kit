/** Code of one file; `file` is the path errors name. */
export interface Source {
  file: string;
  code: string;
}

export type ParamType = "STRING" | "NUMBER" | "BOOLEAN" | "DATE" | "OBJECT" | "ARRAY";

export interface Param {
  name: string;
  type: ParamType;
  required: boolean;
}

export interface SharedSource extends Source {
  snippet: string;
  params: Param[];
}

/** Values of `event.get` by path, or a function that answers a path in the data language the code chose. */
export type FieldValues = Record<string, unknown> | ((path: string, language: string | undefined) => unknown);

/** One row of a list, as a print form reads it. */
export interface PrintRow {
  /** Values of `field` by path; an empty one is `null`. */
  fields?: Record<string, unknown>;
  /** Texts of `label` by path. */
  labels?: Record<string, string | null>;
}

/** Who prints, or the form that is printed. */
export interface PrintRef {
  id?: string;
  name: string;
}

/** What a print form's code reads as `input`. */
export interface PrintData {
  fields: Record<string, unknown>;
  labels: Record<string, string | null>;
  lists: Record<string, PrintRow[]>;
  /** At least one. */
  pages: Record<string, string>[];
  copies: number;
  user: PrintRef;
  form: PrintRef;
  language: string | null;
}

export type Entry =
  | { kind: "subscription"; source: Source; event: object; fields: FieldValues }
  | { kind: "snippet"; snippet: string; input: object }
  /** A print form's code; one that computes answers its value and calls no connection. */
  | { kind: "form"; source: Source; input: PrintData; compute: boolean };

export interface Job {
  entry: Entry;
  snippets: SharedSource[];
  variables: Record<string, string>;
  connections: Record<string, Stub>;
  limitMs: number;
}

export interface LogLine {
  level: "INFO" | "DEBUG" | "WARN" | "ERROR";
  text: string;
  /** The shared snippet that wrote the line; absent for a line of the code that ran. */
  source?: string;
}

/** A request the code made, as the connection's server would get it; header names are in lower case. */
export interface SentRequest {
  connection: string;
  method: string;
  path: string;
  headers: Record<string, string>;
  body?: string;
  /** The body as a value, when it is JSON. */
  json?: unknown;
}

/** A server's answer: 200 with `{}` unless it says otherwise. */
export interface Answer {
  status?: number;
  headers?: Record<string, string>;
  json?: unknown;
  body?: string;
}

export interface Unreachable {
  unreachable: "DNS" | "REFUSED" | "TIMEOUT" | "TLS";
}

export type Reply = Answer | Unreachable;

/** What a connection answers: the same to every call, one after another, or what a function decides. */
export type Stub = Reply | Reply[] | ((request: SentRequest) => Reply);

/** A place in the code: a line of a shared snippet, or of the code that ran when `snippet` is absent. */
export interface Frame {
  snippet?: string;
  line?: number;
}

export interface ParameterFailure {
  code: string;
  snippet: string;
  parameter?: string;
  expected?: string;
  received?: string;
  preview?: string;
}

/** Why the code failed, as WMS would report it. */
export interface Failure {
  kind: "SCRIPT_ERROR" | "SYNTAX_ERROR" | "PARAMETER" | "LIMIT_EXCEEDED" | "POLICY_VIOLATION";
  message: string;
  /** The line of the code that ran. */
  line?: number;
  /** From the innermost place outwards. */
  frames: Frame[];
  /** The file of the innermost place. */
  file?: string;
  connection?: string;
  httpStatus?: number;
  limit?: "CPU";
  refusal?: "FULL_URL" | "OUTSIDE_ADDRESS";
  target?: string;
  parameter?: ParameterFailure;
}

export interface Outcome {
  error?: Failure;
  logs: LogLine[];
  requests: SentRequest[];
  /** The value of a shared snippet that ran as the entry, or of a form that computes. */
  result?: unknown;
  /** The data language `event.language` chose. */
  language?: string;
}
